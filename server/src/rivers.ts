import { z } from "zod";
import { sql } from "./db.ts";
import { announce } from "./live.ts";
import { tellStaff } from "./notices.ts";
import { assess, higher, type Forecast, type Risk, type StationNow } from "./risk.ts";
import { sendSms } from "./senders.ts";
import { isSmsEnabled } from "./settings.ts";

// Data from before the flood: river level and rain from the BIPAD portal (hydrology.gov.np),
// rain and river forecast from Open-Meteo.
const BIPAD = "https://bipadportal.gov.np/api/v1";
const num = z.number().nullish();
const Point = z.object({ coordinates: z.tuple([z.number(), z.number()]) }).nullish();
const River = z.object({
  id: z.number(), title: z.string(), basin: z.string().nullish(), point: Point, waterLevel: num, warningLevel: num,
  dangerLevel: num, waterLevelOn: z.string().nullish(), status: z.string().nullish(),
});
const Rain = z.object({
  id: z.number(), title: z.string(), basin: z.string().nullish(), point: Point, measuredOn: z.string().nullish(),
  status: z.string().nullish(), averages: z.array(z.object({ interval: z.number(), value: num })).nullish(),
});

async function feed<T>(path: string, shape: z.ZodType<T>): Promise<T[]> {
  const res = await fetch(`${BIPAD}/${path}/?limit=2000`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`BIPAD ${path} answered ${res.status}`);
  const { results } = z.object({ results: z.array(z.unknown()) }).parse(await res.json());
  return results.flatMap((r) => { const ok = shape.safeParse(r); return ok.success ? [ok.data] : []; }); // skip broken rows, keep the rest
}

export async function refreshStations() {
  const answers = await Promise.allSettled([feed("river-stations", River), feed("rain-stations", Rain)]);
  const rows: object[] = [];
  if (answers[0].status === "fulfilled") for (const s of answers[0].value) {
    if (s.point) rows.push({ id: `river-${s.id}`, kind: "river", name: s.title, basin: s.basin, lat: s.point.coordinates[1], lng: s.point.coordinates[0],
      warning_level: s.warningLevel, danger_level: s.dangerLevel, value: s.waterLevel, value_1h: null, official_status: s.status, measured_at: s.waterLevelOn });
  }
  if (answers[1].status === "fulfilled") for (const s of answers[1].value) {
    const over = (hours: number) => s.averages?.find((a) => a.interval === hours)?.value ?? null;
    if (s.point) rows.push({ id: `rain-${s.id}`, kind: "rain", name: s.title, basin: s.basin, lat: s.point.coordinates[1], lng: s.point.coordinates[0],
      warning_level: null, danger_level: null, value: over(24), value_1h: over(1), official_status: s.status, measured_at: s.measuredOn });
  }
  for (const a of answers) if (a.status === "rejected") console.warn("River data:", (a.reason as Error).message);
  if (!rows.length) return;
  await sql`
    insert into stations (id, kind, name, basin, lat, lng, warning_level, danger_level, value, value_1h, official_status, measured_at)
    select * from jsonb_to_recordset(${sql.json(rows as never)}) as r(id text, kind text, name text, basin text, lat float8, lng float8,
      warning_level float8, danger_level float8, value float8, value_1h float8, official_status text, measured_at timestamptz)
    on conflict (id) do update set name = excluded.name, basin = excluded.basin, lat = excluded.lat, lng = excluded.lng,
      warning_level = excluded.warning_level, danger_level = excluded.danger_level, value = excluded.value, value_1h = excluded.value_1h,
      official_status = excluded.official_status, measured_at = excluded.measured_at, updated_at = now()`;
  await linkNewWards();
  await sql`
    insert into readings (station_id, measured_at, value)
    select id, measured_at, value from stations
     where value is not null and measured_at is not null and id in (select station_id from ward_stations)
    on conflict do nothing`;
}

// A ward without stations gets the 3 nearest working river stations and the 2 nearest rain stations.
async function linkNewWards() {
  await sql`
    insert into ward_stations (ward_id, station_id)
    select w.id, s.id from wards w cross join lateral (
      select id, kind, row_number() over (partition by kind order by (lat - w.lat) ^ 2 + (lng - w.lng) ^ 2) as place
        from stations where value is not null and measured_at > now() - interval '6 hours' and (kind = 'rain' or warning_level is not null)) s
     where w.status in ('approved','open','pending') and not exists (select 1 from ward_stations x where x.ward_id = w.id)
       and s.place <= case s.kind when 'river' then 3 else 2 end
    on conflict do nothing`;
}

const Weather = z.object({ hourly: z.object({ time: z.array(z.number()), precipitation: z.array(z.number().nullable()) }) });
const Flow = z.array(z.object({ daily: z.object({ time: z.array(z.string()), river_discharge: z.array(z.number().nullable()) }) }));

export async function refreshForecasts() {
  const wards = await sql<{ id: string; lat: number; lng: number }[]>`select id, lat, lng from wards where status in ('approved','open','pending') and (forecast_at is null or forecast_at < now() - interval '10 minutes')`;
  for (const w of wards) {
    const [river] = await sql<{ name: string; lat: number; lng: number }[]>`
      select s.name, s.lat, s.lng from ward_stations x join stations s on s.id = x.station_id
       where x.ward_id = ${w.id} and s.kind = 'river' order by (s.lat - ${w.lat}) ^ 2 + (s.lng - ${w.lng}) ^ 2 limit 1`;
    try {
      const forecast: Forecast = { rain: await rainAt(w.lat, w.lng), river: river ? await flowAt(river.lat, river.lng) : [], river_station: river?.name ?? null };
      await sql`update wards set forecast = ${sql.json(forecast as never)}, forecast_at = now() where id = ${w.id}`;
    } catch (e) {
      console.warn("Forecast:", (e as Error).message); // keep the last one, forecast_at shows its age
    }
  }
}
async function rainAt(lat: number, lng: number) {
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=precipitation&forecast_hours=72&timeformat=unixtime`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`rain forecast answered ${res.status}`);
  const { hourly } = Weather.parse(await res.json());
  return hourly.time.map((t, i) => ({ time: new Date(t * 1000).toISOString(), mm: hourly.precipitation[i] ?? 0 }));
}
// The river model works in 5 km squares and a station can sit just outside the river's square.
// So ask for the 9 squares around it and take the one that carries the river.
async function flowAt(lat: number, lng: number) {
  const steps = [-0.05, 0, 0.05];
  const points = steps.flatMap((a) => steps.map((b) => [(lat + a).toFixed(3), (lng + b).toFixed(3)]));
  const res = await fetch(`https://flood-api.open-meteo.com/v1/flood?latitude=${points.map((p) => p[0])}&longitude=${points.map((p) => p[1])}&daily=river_discharge&past_days=14&forecast_days=7`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`river forecast answered ${res.status}`);
  const total = (flow: (number | null)[]) => flow.reduce<number>((a, b) => a + (b ?? 0), 0);
  const { daily } = Flow.parse(await res.json()).sort((a, b) => total(b.daily.river_discharge) - total(a.daily.river_discharge))[0];
  return daily.time.map((day, i) => ({ day, flow: daily.river_discharge[i] ?? 0 }));
}

export async function assessWards() {
  const wards = await sql<{ id: string; name_en: string; rain_watch_mm: number; forecast: Forecast | null; risk_level: Risk }[]>`
    select id, name_en, rain_watch_mm, forecast, risk_level from wards where status in ('approved','open','pending')`;
  for (const w of wards) {
    const stations = await sql<StationNow[]>`
      select s.id, s.kind, s.name, s.warning_level, s.danger_level, s.value, s.official_status, s.measured_at,
             coalesce((select json_agg(json_build_object('at', r.measured_at, 'value', r.value) order by r.measured_at)
                from readings r where r.station_id = s.id and r.measured_at > now() - interval '4 hours'), '[]') as readings
        from ward_stations x join stations s on s.id = x.station_id where x.ward_id = ${w.id}`;
    for (const s of stations) s.readings = s.readings.map((r) => ({ at: new Date(r.at), value: r.value }));
    const { level, reasons } = assess(stations, w.forecast, w.rain_watch_mm);
    await sql`update wards set risk_level = ${level}, risk = ${sql.json({ reasons } as never)}, risk_at = now() where id = ${w.id}`;
    await announce({ type: "changed", ward_id: w.id, what: "risk" });
    if (higher(level, w.risk_level) && level !== "watch") await wakeStaff(w.id, w.name_en, level);
  }
}
// An officer may not be looking at the dashboard. A person still decides whether to alert the ward.
async function wakeStaff(ward_id: string, ward: string, level: Risk) {
  await tellStaff(sql, ward_id, { level: level === "danger" ? "danger" : "warning", title_ne: "बाढीको जोखिम बढ्यो", title_en: "The flood risk has risen", body: ward, link: "/" });
  await tellStaff(sql, null, { level: level === "danger" ? "danger" : "warning", title_ne: "वडामा बाढीको जोखिम बढ्यो", title_en: "The flood risk has risen in a ward", body: ward, link: "/readiness" });
  if (await isSmsEnabled()) {
    const staff = await sql<{ phone: string }[]>`select phone from staff where ward_id = ${ward_id} and phone is not null`;
    for (const { phone } of staff) await sendSms(phone, `Suniyo: flood risk for ${ward} is now ${level.toUpperCase()}. Open the dashboard and decide.`).catch(() => {});
  }
}

export async function refreshAll() {
  await refreshStations();
  await assessWards();
}
