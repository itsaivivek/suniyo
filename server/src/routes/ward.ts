import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cancelAlert, preview, remind, sendAlert } from "../alerts.ts";
import { checkPassword, endSession, hashPassword, staffOf, startSession, type Staff } from "../auth.ts";
import { config } from "../config.ts";
import { audit, sql } from "../db.ts";
import { addressOf, AppError, notFound } from "../errors.ts";
import { addJob } from "../jobs.ts";
import { addDashboard, announce } from "../live.ts";
import { normalPhone } from "../phone.ts";
import { connected, sendSms } from "../senders.ts";

const id = z.uuid();
const mobile = z.string().max(20).transform((v, ctx) => normalPhone(v) ?? (ctx.addIssue({ code: "custom", message: "phone" }), z.NEVER));
const name = z.string().trim().min(1).max(120);
const other = z.string().trim().max(120).default("");
const lat = z.number().min(-90).max(90).nullish().transform((v) => v ?? null), lng = z.number().min(-180).max(180).nullish().transform((v) => v ?? null);
const special = z.array(z.enum(["child", "elderly", "pregnant", "disability", "illness"])).max(5).default([]);

const Alert = z.object({
  level: z.enum(["info", "watch", "warning", "danger"]), practice: z.boolean(),
  title_ne: z.string().trim().min(3).max(120), title_en: z.string().trim().max(120).default(""),
  body_ne: z.string().trim().min(3).max(1000), body_en: z.string().trim().max(1000).default(""),
  area_ids: z.array(id).min(1).max(200).nullable(), voice_id: id.nullable(),
  sms: z.enum(["none", "without_app", "everyone"]), call: z.enum(["none", "without_app", "everyone"]),
  escalate_minutes: z.number().int().min(1).max(120).nullable(), hours: z.number().int().min(1).max(72),
});
const Person = z.object({ name: z.string().trim().min(2).max(80), phone: mobile, area_id: id.nullable(), members: z.number().int().min(1).max(50).default(1), special });
const HelpChange = z.object({
  status: z.enum(["on_the_way", "delivered", "cancelled"]), organisation_id: id.nullish(), qty: z.number().int().min(1).max(1000).nullish(),
  handled_by: z.string().trim().max(120).nullish(), give_again: z.boolean().default(false),
});
const ITEMS = ["food", "water", "shelter", "medicine"] as const;

type WithId = { Params: { id: string } };
const adminOf = async (req: FastifyRequest): Promise<Staff> => {
  const staff = await staffOf(req);
  if (staff.role !== "admin") throw new AppError(403, "ADMIN_ONLY");
  return staff;
};

export async function wardRoutes(app: FastifyInstance) {
  app.addContentTypeParser("audio/wav", { parseAs: "buffer", bodyLimit: 4 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  // ---------- sign in ----------
  app.post("/login", { config: { rateLimit: { max: 10, timeWindow: "10 minutes", keyGenerator: addressOf } } }, async (req, reply) => {
    const b = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(req.body);
    const [staff] = await sql<{ id: string; password_hash: string }[]>`select id, password_hash from staff where email = ${b.email.trim().toLowerCase()}`;
    if (!(await checkPassword(b.password, staff?.password_hash))) throw new AppError(401, "WRONG_LOGIN");
    await startSession(reply, staff.id);
    return { ok: true };
  });
  app.post("/logout", async (req, reply) => { await endSession(req, reply); return { ok: true }; });
  app.get("/me", async (req) => {
    const staff = await staffOf(req);
    const [ward] = await sql`select id, name_ne, name_en, phone, lat, lng, rain_watch_mm from wards where id = ${staff.ward_id}`;
    const areas = await sql`select id, name_ne, name_en, lat, lng, flood_risk from areas where ward_id = ${staff.ward_id} order by name_en`;
    const { ward_id: _w, ...me } = staff;
    return { me, ward, areas, connected, public_url: config.publicUrl, app_ready: !!(config.apkUrl || config.apkPath) };
  });
  app.get("/live", {
    websocket: true,
    preValidation: async (req) => { (req as unknown as { staff: Staff }).staff = await staffOf(req); },
  }, (ws, req) => addDashboard(ws, (req as unknown as { staff: Staff }).staff.ward_id));

  // ---------- overview ----------
  app.get("/overview", async (req) => {
    const { ward_id } = await staffOf(req);
    const [ward] = await sql`select risk_level, risk, risk_at, forecast, forecast_at from wards where id = ${ward_id}`;
    const [people] = await sql`
      select count(*)::int as people, coalesce(sum(members), 0)::int as members, count(*) filter (where sample)::int as sample,
             count(*) filter (where exists (select 1 from devices d where d.person_id = p.id))::int as with_app from people p where ward_id = ${ward_id}`;
    const [help] = await sql`
      select count(*) filter (where status = 'new')::int as new, count(*) filter (where status = 'new' and kind in ('rescue','medical'))::int as urgent,
             count(*) filter (where status in ('on_the_way','delivered'))::int as moving, count(*) filter (where status = 'received')::int as received
        from help_requests where ward_id = ${ward_id}`;
    return { ward, people, help, stations: await stationsOf(ward_id), alerts: await alertList(ward_id, 5) };
  });

  // ---------- alerts ----------
  const alertList = (ward_id: string, limit: number, only?: string) => sql`
    select a.id, a.level, a.practice, a.title_ne, a.title_en, a.body_ne, a.body_en, a.area_ids, a.sms, a.call, a.escalate_minutes,
           a.voice_id is not null as has_voice, a.created_at, a.expires_at, a.cancelled_at, (select name from staff s where s.id = a.created_by) as sent_by,
           count(r.*)::int as people, count(r.delivered_at)::int as delivered, count(r.seen_at)::int as seen,
           count(*) filter (where r.reply = 'safe')::int as safe, count(*) filter (where r.reply = 'need_help')::int as need_help,
           (select json_object_agg(k, n) from (select channel || '_' || status as k, count(*)::int as n from messages m where m.alert_id = a.id group by 1) c) as messages
      from alerts a left join recipients r on r.alert_id = a.id
     where a.ward_id = ${ward_id} ${only ? sql`and a.id = ${only}` : sql``} group by a.id order by a.created_at desc limit ${limit}`;

  app.get("/alerts", async (req) => ({ alerts: await alertList((await staffOf(req)).ward_id, 100) }));
  app.get<WithId>("/alerts/:id", async (req) => {
    const { ward_id } = await staffOf(req);
    const [alert] = await alertList(ward_id, 1, id.parse(req.params.id));
    if (!alert) throw notFound();
    // People who need help first, then those who have not answered.
    const people = await sql`
      select p.id, p.name, p.phone, p.members, p.special, p.sample, ar.name_ne as area_ne, ar.name_en as area_en, r.delivered_at, r.seen_at, r.reply, r.reply_at,
             exists (select 1 from devices d where d.person_id = p.id) as with_app,
             (select json_object_agg(channel, status) from messages m where m.alert_id = r.alert_id and m.person_id = p.id) as messages
        from recipients r join people p on p.id = r.person_id left join areas ar on ar.id = p.area_id where r.alert_id = ${alert.id}
       order by case when r.reply = 'need_help' then 0 when r.reply is null then 1 else 2 end, r.seen_at nulls first, cardinality(p.special) desc, p.name limit 2000`;
    return { alert, people };
  });
  app.post("/alerts/preview", async (req) => {
    const { ward_id } = await staffOf(req);
    return preview(ward_id, z.object({ area_ids: z.array(id).nullable() }).parse(req.body).area_ids);
  });
  app.post("/alerts", async (req, reply) => {
    const staff = await staffOf(req);
    reply.status(201);
    return sendAlert(staff, Alert.parse(req.body));
  });
  app.post<WithId>("/alerts/:id/cancel", async (req) => { await cancelAlert(await staffOf(req), id.parse(req.params.id)); return { ok: true }; });
  app.post<WithId>("/alerts/:id/remind", async (req) =>
    remind(await staffOf(req), id.parse(req.params.id), z.object({ channel: z.enum(["sms", "call"]) }).parse(req.body).channel));
  app.post("/voice", async (req, reply) => {
    const { ward_id } = await staffOf(req);
    const wav = req.body;
    if (!Buffer.isBuffer(wav) || wav.length < 1000 || wav.toString("latin1", 0, 4) !== "RIFF") throw new AppError(400, "BAD_RECORDING");
    const [voice] = await sql<{ id: string }[]>`insert into voices (ward_id, wav) values (${ward_id}, ${wav}) returning id`;
    reply.status(201);
    return voice;
  });

  // ---------- rivers and rain ----------
  const stationsOf = (ward_id: string) => sql`
    select s.id, s.kind, s.name, s.basin, s.lat, s.lng, s.warning_level, s.danger_level, s.value, s.value_1h, s.official_status, s.measured_at,
           coalesce(s.measured_at < now() - interval '3 hours', true) as old
      from ward_stations x join stations s on s.id = x.station_id where x.ward_id = ${ward_id} order by s.kind desc, s.name`;
  app.get("/rivers", async (req) => {
    const { ward_id } = await staffOf(req);
    const [ward] = await sql`select risk_level, risk, risk_at, forecast, forecast_at from wards where id = ${ward_id}`;
    const readings = await sql`
      select r.station_id, r.measured_at as at, r.value from readings r join ward_stations x on x.station_id = r.station_id
       where x.ward_id = ${ward_id} and r.measured_at > now() - interval '72 hours' order by r.measured_at`;
    return { ward, stations: await stationsOf(ward_id), readings };
  });
  app.post("/rivers/refresh", { config: { rateLimit: { max: 6, timeWindow: "10 minutes" } } }, async (req) => {
    await staffOf(req);
    await addJob("rivers", {});
    await addJob("forecast", {});
    return { ok: true };
  });
  app.get("/stations", async (req) => { // to choose from, nearest first
    const { ward_id } = await staffOf(req);
    const { q } = z.object({ q: z.string().max(60).default("") }).parse(req.query);
    return { stations: await sql`
      select s.id, s.kind, s.name, s.basin, s.value, s.measured_at, exists (select 1 from ward_stations x where x.ward_id = w.id and x.station_id = s.id) as chosen,
             round(111 * sqrt((s.lat - w.lat) ^ 2 + ((s.lng - w.lng) * cos(radians(w.lat))) ^ 2))::int as km
        from stations s, wards w where w.id = ${ward_id} and (s.name ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`}) order by chosen desc, km limit 40` };
  });
  app.put("/stations", async (req) => {
    const staff = await adminOf(req);
    const { station_ids } = z.object({ station_ids: z.array(z.string().max(30)).min(1).max(12) }).parse(req.body);
    await sql.begin(async (tx) => {
      await tx`delete from ward_stations where ward_id = ${staff.ward_id}`;
      await tx`insert into ward_stations (ward_id, station_id) select ${staff.ward_id}, id from stations where id = any(${station_ids}::text[])`;
      await audit(tx, staff.ward_id, staff.id, "stations_changed", { station_ids });
    });
    await addJob("rivers", {});
    return { ok: true };
  });

  // ---------- help requests ----------
  app.get("/help", async (req) => {
    const { ward_id } = await staffOf(req);
    const requests = await sql`
      select h.id, h.kind, h.people_count, h.note, h.lat, h.lng, h.accuracy, h.place_at, h.status, h.qty, h.handled_by, h.not_received, h.created_at, h.updated_at, h.organisation_id,
             p.name, p.phone, p.special, p.members, ar.name_ne as area_ne, ar.name_en as area_en, (select name from organisations o where o.id = h.organisation_id) as organisation
        from help_requests h join people p on p.id = h.person_id left join areas ar on ar.id = p.area_id
       where h.ward_id = ${ward_id} and (h.status in ('new','on_the_way','delivered') or h.updated_at > now() - interval '7 days')
       order by case when h.status = 'new' then 0 when h.status in ('on_the_way','delivered') then 1 else 2 end,
                case when h.kind in ('rescue','medical') then 0 else 1 end, h.not_received desc, cardinality(p.special) desc, h.created_at limit 500`;
    return { requests, organisations: await stockOf(ward_id) };
  });
  app.post("/help", async (req, reply) => { // for a family that called or came to the office
    const staff = await staffOf(req);
    const b = z.object({ person_id: id, kind: z.enum(["rescue", "medical", ...ITEMS]), people_count: z.number().int().min(1).max(200), note: z.string().trim().max(500).default("") }).parse(req.body);
    const [person] = await sql`select 1 from people where id = ${b.person_id} and ward_id = ${staff.ward_id}`;
    if (!person) throw notFound();
    await sql`insert into help_requests (id, ward_id, person_id, kind, people_count, note) values (${randomUUID()}, ${staff.ward_id}, ${b.person_id}, ${b.kind}, ${b.people_count}, ${b.note})`;
    await announce({ type: "changed", ward_id: staff.ward_id, what: "help" });
    reply.status(201);
    return { ok: true };
  });
  app.patch<WithId>("/help/:id", async (req) => {
    const staff = await staffOf(req);
    const b = HelpChange.parse(req.body);
    await sql.begin(async (tx) => {
      const [h] = await tx<{ id: string; person_id: string; kind: string; status: string; organisation_id: string | null; qty: number | null }[]>`
        select id, person_id, kind, status, organisation_id, qty from help_requests where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id} for update`;
      if (!h) throw notFound();
      const from = { on_the_way: ["new"], delivered: ["on_the_way"], cancelled: ["new", "on_the_way"] }[b.status];
      if (!from.includes(h.status)) throw new AppError(409, "ALREADY_CHANGED");
      const item = (ITEMS as readonly string[]).includes(h.kind);

      if (b.status === "on_the_way") {
        if (item) {
          if (!b.organisation_id || !b.qty) throw new AppError(400, "CHOOSE_ORGANISATION");
          await tx`select 1 from people where id = ${h.person_id} for update`; // two officers, one family: one after the other
          const [given] = await tx`
            select o.name as organisation, x.qty, x.updated_at as at from help_requests x left join organisations o on o.id = x.organisation_id
             where x.person_id = ${h.person_id} and x.kind = ${h.kind} and x.id <> ${h.id} and x.status in ('on_the_way','delivered','received')
               and x.updated_at > now() - interval '24 hours' order by x.updated_at desc limit 1`;
          if (given && !b.give_again) throw new AppError(409, "GIVEN_RECENTLY", { given });
          const taken = await tx`
            update stock s set qty = s.qty - ${b.qty} from organisations o
             where o.id = s.organisation_id and o.id = ${b.organisation_id} and o.ward_id = ${staff.ward_id} and s.item = ${h.kind} and s.qty >= ${b.qty}`;
          if (!taken.count) throw new AppError(409, "NOT_ENOUGH_STOCK");
        } else if (!b.handled_by) throw new AppError(400, "WHO_GOES");
        await tx`update help_requests set status = 'on_the_way', organisation_id = ${item ? b.organisation_id! : null}, qty = ${item ? b.qty! : null},
          handled_by = ${b.handled_by ?? null}, updated_at = now() where id = ${h.id}`;
      } else {
        if (b.status === "cancelled" && h.status === "on_the_way" && h.organisation_id && h.qty) {
          await tx`update stock set qty = qty + ${h.qty} where organisation_id = ${h.organisation_id} and item = ${h.kind}`;
        }
        await tx`update help_requests set status = ${b.status}, updated_at = now() where id = ${h.id}`;
      }
      await audit(tx, staff.ward_id, staff.id, `help_${b.status}`, { help_id: h.id, organisation_id: b.organisation_id, qty: b.qty, give_again: b.give_again });
      await announce({ type: "changed", ward_id: staff.ward_id, what: "help" }, tx);
      await announce({ type: "person", person_id: h.person_id }, tx);
    });
    return { ok: true };
  });
  const stockOf = (ward_id: string) => sql`
    select o.id, o.name, coalesce((select json_object_agg(item, qty) from stock s where s.organisation_id = o.id), '{}') as stock from organisations o where o.ward_id = ${ward_id} order by o.name`;
  app.post("/organisations", async (req, reply) => {
    const staff = await adminOf(req);
    const b = z.object({ name }).parse(req.body);
    const [o] = await sql<{ id: string }[]>`insert into organisations (ward_id, name) values (${staff.ward_id}, ${b.name}) on conflict do nothing returning id`;
    if (!o) throw new AppError(409, "NAME_TAKEN");
    await sql`insert into stock (organisation_id, item) select ${o.id}, unnest(${[...ITEMS]}::text[])`;
    reply.status(201);
    return o;
  });
  app.put<WithId>("/organisations/:id/stock", async (req) => {
    const staff = await staffOf(req);
    const b = z.object({ item: z.enum(ITEMS), qty: z.number().int().min(0).max(100_000) }).parse(req.body);
    const done = await sql`
      insert into stock (organisation_id, item, qty) select id, ${b.item}, ${b.qty} from organisations where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}
      on conflict (organisation_id, item) do update set qty = excluded.qty`;
    if (!done.count) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "stock_set", { organisation_id: req.params.id, ...b });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "help" });
    return { ok: true };
  });

  // ---------- people ----------
  app.get("/people", async (req) => {
    const { ward_id } = await staffOf(req);
    const q = z.object({ q: z.string().max(60).default(""), area: id.optional(), app: z.enum(["yes", "no"]).optional() }).parse(req.query);
    const like = `%${q.q.replace(/[%_\\]/g, "\\$&")}%`;
    return { people: await sql`
      select p.id, p.name, p.phone, p.phone_verified, p.members, p.special, p.sample, p.area_id, p.created_at, a.name_ne as area_ne, a.name_en as area_en, d.last_seen_at, d.id is not null as with_app
        from people p left join areas a on a.id = p.area_id left join lateral (select id, last_seen_at from devices where person_id = p.id order by last_seen_at desc limit 1) d on true
       where p.ward_id = ${ward_id} and (p.name ilike ${like} or p.phone like ${like}) ${q.area ? sql`and p.area_id = ${q.area}` : sql``}
         ${q.app ? (q.app === "yes" ? sql`and d.id is not null` : sql`and d.id is null`) : sql``} order by p.name limit 500` };
  });
  app.post("/people", async (req, reply) => { // one person or a whole list, for homes without a smartphone
    const staff = await staffOf(req);
    const { people } = z.object({ people: z.array(Person).min(1).max(5000) }).parse(req.body);
    const rows = [...new Map(people.map((p) => [p.phone, p])).values()];
    const added = await sql`
      insert into people (ward_id, area_id, name, phone, members, special)
      select ${staff.ward_id}, a.id, r.name, r.phone, r.members, array(select jsonb_array_elements_text(r.special))
        from jsonb_to_recordset(${sql.json(rows as never)}) as r(name text, phone text, area_id uuid, members int, special jsonb)
        left join areas a on a.id = r.area_id and a.ward_id = ${staff.ward_id}
      on conflict (phone) do nothing`;
    await audit(sql, staff.ward_id, staff.id, "people_added", { added: added.count });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "people" });
    reply.status(201);
    return { added: added.count, already: people.length - added.count };
  });
  app.delete<WithId>("/people/:id", async (req) => {
    const staff = await adminOf(req);
    const done = await sql`delete from people where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}`;
    if (!done.count) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "person_removed", { person_id: req.params.id });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "people" });
    return { ok: true };
  });
  app.delete("/sample-people", async (req) => {
    const staff = await adminOf(req);
    const done = await sql`delete from people where ward_id = ${staff.ward_id} and sample`;
    await announce({ type: "changed", ward_id: staff.ward_id, what: "people" });
    return { removed: done.count };
  });

  // ---------- settings ----------
  app.get("/settings", async (req) => {
    const { ward_id } = await staffOf(req);
    return {
      shelters: await sql`select id, name_ne, name_en, lat, lng, capacity from shelters where ward_id = ${ward_id} order by name_en`,
      contacts: await sql`select id, name_ne, name_en, phone, sort from contacts where ward_id = ${ward_id} order by sort, name_en`,
      staff: await sql`select id, name, email, phone, role from staff where ward_id = ${ward_id} order by name`,
      log: await sql`select l.id, l.at, l.action, l.detail, s.name as staff from audit_log l left join staff s on s.id = l.staff_id where l.ward_id = ${ward_id} order by l.id desc limit 50`,
    };
  });
  app.patch("/ward", async (req) => {
    const staff = await adminOf(req);
    const b = z.object({ name_ne: name, name_en: name, phone: z.string().trim().max(20).nullable(), lat: z.number().min(26).max(31), lng: z.number().min(80).max(89), rain_watch_mm: z.number().int().min(10).max(500) }).parse(req.body);
    await sql`update wards set name_ne = ${b.name_ne}, name_en = ${b.name_en}, phone = ${b.phone}, lat = ${b.lat}, lng = ${b.lng}, rain_watch_mm = ${b.rain_watch_mm} where id = ${staff.ward_id}`;
    await audit(sql, staff.ward_id, staff.id, "ward_changed", b);
    await addJob("forecast", {});
    return { ok: true };
  });
  app.post("/areas", async (req, reply) => {
    const staff = await adminOf(req);
    const b = z.object({ name_ne: name, name_en: name, lat, lng, flood_risk: z.enum(["low", "medium", "high"]) }).parse(req.body);
    reply.status(201);
    return (await sql`insert into areas ${sql({ ward_id: staff.ward_id, ...b })} returning id`)[0];
  });
  app.post("/shelters", async (req, reply) => {
    const staff = await adminOf(req);
    const b = z.object({ name_ne: name, name_en: other, lat, lng, capacity: z.number().int().min(1).max(100_000).nullish().transform((v) => v ?? null) }).parse(req.body);
    reply.status(201);
    return (await sql`insert into shelters ${sql({ ward_id: staff.ward_id, ...b })} returning id`)[0];
  });
  app.post("/contacts", async (req, reply) => {
    const staff = await adminOf(req);
    const b = z.object({ name_ne: name, name_en: other, phone: z.string().trim().regex(/^\+?[\d\- ]{3,20}$/), sort: z.number().int().min(0).max(999).default(50) }).parse(req.body);
    reply.status(201);
    return (await sql`insert into contacts ${sql({ ward_id: staff.ward_id, ...b })} returning id`)[0];
  });
  for (const table of ["areas", "shelters", "contacts"] as const) {
    app.delete<WithId>(`/${table}/:id`, async (req) => {
      const staff = await adminOf(req);
      const done = await sql`delete from ${sql(table)} where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}`;
      if (!done.count) throw notFound();
      return { ok: true };
    });
  }
  app.post("/staff", async (req, reply) => {
    const staff = await adminOf(req);
    const b = z.object({ name, email: z.email().max(200).transform((e) => e.toLowerCase()), phone: mobile.nullish(), password: z.string().min(10).max(200), role: z.enum(["admin", "officer"]) }).parse(req.body);
    const added = await sql`
      insert into staff (ward_id, name, email, phone, password_hash, role)
      values (${staff.ward_id}, ${b.name}, ${b.email}, ${b.phone ?? null}, ${await hashPassword(b.password)}, ${b.role}) on conflict (email) do nothing`;
    if (!added.count) throw new AppError(409, "EMAIL_TAKEN");
    await audit(sql, staff.ward_id, staff.id, "staff_added", { email: b.email, role: b.role });
    reply.status(201);
    return { ok: true };
  });
  app.delete<WithId>("/staff/:id", async (req) => {
    const staff = await adminOf(req);
    if (req.params.id === staff.id) throw new AppError(409, "THAT_IS_YOU");
    const done = await sql`delete from staff where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}`;
    if (!done.count) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "staff_removed", { staff_id: req.params.id });
    return { ok: true };
  });
  app.post("/password", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const staff = await staffOf(req);
    const b = z.object({ old: z.string().max(200), new: z.string().min(10).max(200) }).parse(req.body);
    const [row] = await sql<{ password_hash: string }[]>`select password_hash from staff where id = ${staff.id}`;
    if (!(await checkPassword(b.old, row.password_hash))) throw new AppError(400, "WRONG_LOGIN");
    await sql`update staff set password_hash = ${await hashPassword(b.new)} where id = ${staff.id}`;
    await sql`delete from staff_sessions where staff_id = ${staff.id}`; // signs out every other browser
    await startSession(reply, staff.id);
    return { ok: true };
  });
  app.post("/test-sms", { config: { rateLimit: { max: 5, timeWindow: "10 minutes" } } }, async (req) => {
    const staff = await adminOf(req);
    const b = z.object({ phone: mobile }).parse(req.body);
    if (!(await sendSms(b.phone, "Suniyo: यो परीक्षण SMS हो। This is a test."))) throw new AppError(409, "SMS_NOT_CONNECTED");
    await audit(sql, staff.ward_id, staff.id, "test_sms");
    return { ok: true };
  });
}
