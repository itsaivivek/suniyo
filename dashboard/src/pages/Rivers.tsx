import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudRain, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Station, type WardRisk } from "../api.ts";
import { Button, Card, Empty, Problem, Sheet, useMe, Wait } from "../ui.tsx";
import { clock, dayClock, useWords } from "../words.tsx";
import { RiskCard, RiverLine } from "./Overview.tsx";

interface Data { ward: WardRisk; stations: Station[]; readings: { station_id: string; at: string; value: number }[] }
const axis = { tick: { fill: "var(--soft)", fontSize: 12 }, tickLine: false, axisLine: false } as const;
const box = { background: "var(--glass-strong)", border: "1px solid var(--line)", borderRadius: 12, color: "var(--ink)" };

export function Rivers() {
  const { t } = useWords();
  const me = useMe();
  const { data } = useQuery({ queryKey: ["rivers"], queryFn: () => api.get<Data>("/rivers") });
  const refresh = useMutation({ mutationFn: () => api.post("/rivers/refresh") });
  const [choosing, setChoosing] = useState(false);
  if (!data || !me.data) return <Wait />;
  const rivers = data.stations.filter((s) => s.kind === "river"), rain = data.stations.filter((s) => s.kind === "rain");
  const { forecast, forecast_at } = data.ward;
  const flow = forecast?.river.map((d) => ({ day: d.day.slice(5), flow: Math.round(d.flow) })) ?? [];
  const wet = Array.from({ length: Math.ceil((forecast?.rain.length ?? 0) / 6) }, (_, i) => {
    const part = forecast!.rain.slice(i * 6, i * 6 + 6);
    return { at: dayClock(part[0].time), mm: Math.round(part.reduce((a, h) => a + h.mm, 0) * 10) / 10 };
  });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1"><h1 className="text-2xl">{t("नदी र वर्षा", "River and rain")}</h1>
        <div className="flex gap-2"><Button look="plain" onClick={() => refresh.mutate()} disabled={refresh.isPending || refresh.isSuccess}><RefreshCw size={17} />{refresh.isSuccess ? t("मागियो, केही सेकेन्डमा आउँछ", "Asked, takes a few seconds") : t("अहिले हेर्नुहोस्", "Check now")}</Button>
          {me.data.me.role === "admin" && <Button look="plain" onClick={() => setChoosing(true)}><SlidersHorizontal size={17} />{t("केन्द्र छान्नुहोस्", "Choose stations")}</Button>}</div></div>
      <Problem error={refresh.error} />
      <RiskCard ward={data.ward} />
      <div className="grid gap-5 xl:grid-cols-2">
        {rivers.map((s) => {
          const points = data.readings.filter((r) => r.station_id === s.id).map((r) => ({ at: Date.parse(r.at), value: r.value }));
          return (
            <Card key={s.id}>
              <RiverLine s={s} />
              {points.length > 1 ? <div className="mt-3 h-44" role="img" aria-label={t(`${s.name} को सतह, पछिल्लो 72 घण्टा`, `Level of ${s.name}, last 72 hours`)}>
                <ResponsiveContainer><LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}><CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis dataKey="at" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v) => clock(new Date(v).toISOString())} minTickGap={50} {...axis} /><YAxis domain={["auto", "auto"]} {...axis} />
                  <Tooltip contentStyle={box} labelFormatter={(v) => dayClock(new Date(Number(v)).toISOString())} formatter={(v) => [`${v} m`, t("सतह", "Level")]} />
                  {s.warning_level && <ReferenceLine y={s.warning_level} stroke="var(--warning)" strokeDasharray="5 4" />}{s.danger_level && <ReferenceLine y={s.danger_level} stroke="var(--danger)" strokeDasharray="5 4" />}
                  <Line dataKey="value" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
                : <p className="mt-2 text-sm text-soft">{t("ग्राफ बनाउन केही मापन चाहिन्छ। हरेक 10 मिनेटमा आउँछ।", "The graph needs a few readings. They come every 10 minutes.")}</p>}
            </Card>
          );
        })}
        {!data.stations.length && <Card><Empty>{t("नदीको तथ्याङ्क आउँदैछ…", "Getting river data…")}</Empty></Card>}
        {wet.length > 0 && <Card title={t("आगामी 3 दिनको वर्षा", "Rain in the next 3 days")}>
          <div className="h-44" role="img" aria-label={t("6 घण्टे वर्षाको पूर्वानुमान, मिमि", "Rain forecast per 6 hours, mm")}><ResponsiveContainer><BarChart data={wet} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}><CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="at" minTickGap={30} {...axis} /><YAxis domain={[0, (max: number) => Math.max(10, max)]} {...axis} /><Tooltip contentStyle={box} cursor={{ fill: "var(--press)" }} formatter={(v) => [`${v} mm`, t("6 घण्टामा", "in 6 hours")]} /><Bar dataKey="mm" fill="var(--accent)" radius={[5, 5, 0, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer></div>
          <p className="mt-1 text-sm text-soft">{t("जम्मा", "Total")} {Math.round(forecast!.rain.reduce((a, h) => a + h.mm, 0))} mm</p></Card>}
        {flow.length > 0 && <Card title={t("नदीको बहाव पूर्वानुमान", "River flow forecast")}>
          <div className="h-44" role="img" aria-label={t("दैनिक बहाव, घन मिटर प्रति सेकेन्ड", "Daily flow, cubic metres per second")}><ResponsiveContainer><LineChart data={flow} margin={{ top: 8, right: 8, bottom: 0, left: -10 }}><CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="day" minTickGap={24} {...axis} /><YAxis {...axis} /><Tooltip contentStyle={box} formatter={(v) => [`${v} m³/s`, t("बहाव", "Flow")]} /><ReferenceLine x={new Date().toISOString().slice(5, 10)} stroke="var(--soft)" label={{ value: t("आज", "Today"), fill: "var(--soft)", fontSize: 12, position: "insideTopLeft" }} />
            <Line dataKey="flow" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
          <p className="mt-1 text-sm text-soft">{forecast!.river_station}</p></Card>}
        {rain.length > 0 && <Card title={t("वर्षा मापन", "Rain stations")}><ul className="divide-y divide-line">{rain.map((s) => <li key={s.id} className="flex items-center gap-3 py-2.5"><CloudRain size={20} className="text-accent" /><span className="flex-1">{s.name}<span className="block text-sm text-soft">{s.measured_at && dayClock(s.measured_at)} {s.old && <b className="text-warning">{t("पुरानो", "Old")}</b>}</span></span><span className="text-right tabular-nums"><b>{s.value ?? "–"} mm</b><span className="block text-sm text-soft">{t("24 घण्टामा", "in 24 hours")}</span></span></li>)}</ul></Card>}
      </div>
      <p className="px-1 text-sm">{t("स्रोत", "Sources")}: BIPAD Portal (hydrology.gov.np), Open-Meteo (CC BY 4.0){forecast_at && `, ${t("पूर्वानुमान", "forecast from")} ${dayClock(forecast_at)}`}. {t("पूर्वानुमान गलत हुन सक्छ।", "Forecasts can be wrong.")}</p>
      {choosing && <Choose chosen={data.stations} onClose={() => setChoosing(false)} />}
    </div>
  );
}

function Choose({ chosen, onClose }: { chosen: Station[]; onClose: () => void }) {
  const { t } = useWords();
  const client = useQueryClient();
  const [q, setQ] = useState(""), [ids, setIds] = useState(() => chosen.map((s) => s.id));
  const { data } = useQuery({ queryKey: ["stations", q], queryFn: () => api.get<{ stations: (Station & { km: number })[] }>(`/stations?q=${encodeURIComponent(q)}`) });
  const save = useMutation({ mutationFn: () => api.put("/stations", { station_ids: ids }), onSuccess: async () => { await client.invalidateQueries(); onClose(); } });
  return (
    <Sheet title={t("कुन केन्द्र हेर्ने?", "Which stations to watch?")} onClose={onClose}>
      <input className="field mb-3" type="search" placeholder={t("नदी वा ठाउँको नाम", "River or place name")} aria-label={t("खोज्नुहोस्", "Search")} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">{data?.stations.map((s) => <li key={s.id}><label className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5"><input type="checkbox" className="size-5 accent-(--accent)" checked={ids.includes(s.id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))} /><span className="flex-1 leading-snug">{s.name}<span className="block text-sm text-soft">{s.kind === "river" ? t("नदी", "River") : t("वर्षा", "Rain")}, {s.km} km{!s.measured_at || Date.now() - Date.parse(s.measured_at) > 6 * 3600e3 ? `, ${t("अहिले बन्द", "not working now")}` : ""}</span></span></label></li>)}</ul>
      <Problem error={save.error} /><div className="mt-4 flex justify-end"><Button disabled={!ids.length || ids.length > 12 || save.isPending} onClick={() => save.mutate()}>{t("राख्नुहोस्", "Save")} ({ids.length})</Button></div>
    </Sheet>
  );
}
