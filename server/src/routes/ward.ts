import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { cancelAlert, preview, remind, sendAlert } from "../alerts.ts";
import { checkPassword, endSession, hashPassword, sha, staffOf, startSession, wardStaffOf, type Staff, type WardStaff } from "../auth.ts";
import { previewCampaign, sendCampaign } from "../campaigns.ts";
import { config } from "../config.ts";
import { audit, sql } from "../db.ts";
import { AppError, notFound } from "../errors.ts";
import { addJob } from "../jobs.ts";
import { addDashboard, announce } from "../live.ts";
import { bell, ITEM_WORDS, readBell, tellPerson, tellStaff } from "../notices.ts";
import { placeOf, wardAt } from "../places.ts";
import { normalPhone } from "../phone.ts";
import { LIMITS } from "../rateLimit.ts";
import { connected, sendSms } from "../senders.ts";
import { getSmsSettings, isSmsEnabled, setSmsEnabled } from "../settings.ts";
import { gateway, resultOf, type SmsResult } from "../textbee.ts";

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
const Person = z.object({
  name: z.string().trim().min(2).max(80), phone: mobile, area_id: id.nullable(),
  members: z.number().int().min(1).max(50).default(1), special,
  verification_status: z.enum(["verified", "unverified"]).default("verified"),
});
const WardRegister = z.object({
  municipality_id: z.number().int(), ward_number: z.number().int().min(1).max(99),
  name_ne: other, name_en: other,                // empty: "Rajapur Ward 4"
  office_address: z.string().trim().max(200).default(""), phone: z.string().trim().min(3).max(20),
  lat: z.number().min(26).max(31).nullish(), lng: z.number().min(80).max(89).nullish(), // empty: the middle of the ward
  toles: z.array(z.object({ name_ne: name, name_en: other, flood_risk: z.enum(["low", "medium", "high"]).default("medium") })).max(60).default([]),
  profile: z.object({
    chairperson: other, secretary: other, population: z.number().int().min(0).max(500_000).nullish(), households: z.number().int().min(0).max(100_000).nullish(),
    river: other, risk_note: z.string().trim().max(500).default(""), shelter: other, volunteers: z.number().int().min(0).max(10_000).nullish(),
  }).prefault({}),
  admin_name: z.string().trim().min(2).max(120),
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  admin_phone: mobile.nullish(),
  password: z.string().min(10).max(200),
});
const SERVICES = ["rescue_team", "medical_team", "boat", "food", "water", "shelter", "medicine", "blanket", "equipment", "road", "other"] as const;
const Campaign = z.object({
  title: z.string().trim().min(3).max(120),
  message_ne: z.string().trim().min(3).max(460),
  message_en: z.string().trim().max(460).default(""),
  audience: z.enum(["without_app", "verified_without_app", "unverified", "pending_verification", "all_non_verified"]),
  area_ids: z.array(id).min(1).max(200).nullable(),
  voice_id: id.nullable(),
  sms: z.boolean(),
  call: z.boolean(),
});
const HelpChange = z.object({
  status: z.enum(["on_the_way", "delivered", "cancelled"]), organisation_id: id.nullish(), qty: z.number().int().min(1).max(1000).nullish(),
  handled_by: z.string().trim().max(120).nullish(), give_again: z.boolean().default(false),
});
const ITEMS = ["food", "water", "shelter", "medicine"] as const;

type WithId = { Params: { id: string } };
type WithDoc = { Params: { id: string; side: string } };
const adminOf = async (req: FastifyRequest): Promise<WardStaff> => {
  const staff = await wardStaffOf(req);
  if (staff.role !== "admin") throw new AppError(403, "ADMIN_ONLY");
  return staff;
};

export async function wardRoutes(app: FastifyInstance) {
  app.addContentTypeParser("audio/wav", { parseAs: "buffer", bodyLimit: 4 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  // ---------- ward self-registration (reviewed by municipality super admin) ----------
  app.post("/register", LIMITS.wardRegister, async (req, reply) => {
    const b = WardRegister.parse(req.body);
    const password_hash = await hashPassword(b.password);
    const place = placeOf(b.municipality_id, b.ward_number);
    if (!place) throw new AppError(400, "CHECK_INPUT");
    const created = await sql.begin(async (tx) => {
      if ((await tx`select 1 from staff where email = ${b.email}`).length) throw new AppError(409, "EMAIL_TAKEN");
      // If residents came first, their ward exists already as "open": the office takes it over, with everybody in it.
      const ward_id = await wardAt(tx, b.municipality_id, b.ward_number);
      const m = place.municipality;
      const [ward] = await tx<{ id: string }[]>`
        update wards set status = 'pending', name_ne = ${b.name_ne || `${m.name_ne} वडा ${b.ward_number}`}, name_en = ${b.name_en || `${m.name_en} Ward ${b.ward_number}`},
               office_address = ${b.office_address}, phone = ${b.phone}, lat = ${b.lat ?? place.lat}, lng = ${b.lng ?? place.lng}, contact_name = ${b.admin_name}, contact_email = ${b.email},
               profile = ${tx.json(b.profile as never)}, created_at = now()
         where id = ${ward_id} and status = 'open' returning id`;
      if (!ward) throw new AppError(409, "WARD_NUMBER_TAKEN");
      for (const t of b.toles) await tx`insert into areas (ward_id, name_ne, name_en, flood_risk) values (${ward.id}, ${t.name_ne}, ${t.name_en || t.name_ne}, ${t.flood_risk})`;
      await tx`
        insert into staff (ward_id, name, email, phone, password_hash, role)
        values (${ward.id}, ${b.admin_name}, ${b.email}, ${b.admin_phone ?? null}, ${password_hash}, 'admin')`;
      await audit(tx, ward.id, null, "ward_registered", { ward_number: b.ward_number, municipality: m.name_en, email: b.email });
      await tellStaff(tx, null, { level: "warning", title_ne: "नयाँ वडा दर्ता भयो", title_en: "A new ward has registered", body: `${m.name_en} ${b.ward_number}`, link: "/wards?status=pending" });
      await announce({ type: "admin_changed", what: "wards" }, tx);
      return ward;
    });
    reply.status(201);
    return { ok: true, id: created.id, status: "pending" };
  });

  // ---------- sign in ----------
  app.post("/login", LIMITS.staffLogin, async (req, reply) => {
    const b = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(req.body);
    const [staff] = await sql<{ id: string; password_hash: string; role: string; ward_status: string | null; review_note: string | null }[]>`
      select s.id, s.password_hash, s.role, w.status as ward_status, w.review_note
        from staff s left join wards w on w.id = s.ward_id
       where s.email = ${b.email.trim().toLowerCase()}`;
    if (!(await checkPassword(b.password, staff?.password_hash))) throw new AppError(401, "WRONG_LOGIN");
    if (staff.role !== "super_admin") {
      if (staff.ward_status === "pending") throw new AppError(403, "WARD_PENDING");
      if (staff.ward_status === "rejected") throw new AppError(403, "WARD_REJECTED", staff.review_note ? { note: staff.review_note } : undefined);
      if (staff.ward_status === "suspended") throw new AppError(403, "WARD_SUSPENDED", staff.review_note ? { note: staff.review_note } : undefined);
    }
    await startSession(reply, staff.id);
    return { ok: true, role: staff.role };
  });
  app.post("/logout", async (req, reply) => { await endSession(req, reply); return { ok: true }; });
  app.get("/me", async (req) => {
    const staff = await staffOf(req);
    const sms = await getSmsSettings();
    const liveConnected = { ...connected, sms: sms.active };
    const { ward_id, ...me } = staff;
    if (staff.role === "super_admin" || !ward_id) {
      return { me, ward: null, municipality: config.municipality, areas: [], connected: liveConnected, sms_settings: sms, public_url: config.publicUrl, app_ready: !!(config.apkUrl || config.apkPath) };
    }
    const [ward] = await sql`
      select id, ward_number, municipality, name_ne, name_en, office_address, phone, lat, lng, rain_watch_mm, status
        from wards where id = ${ward_id}`;
    const areas = await sql`select id, name_ne, name_en, lat, lng, flood_risk from areas where ward_id = ${ward_id} order by name_en`;
    return { me, ward, municipality: ward?.municipality ?? config.municipality, areas, connected: liveConnected, sms_settings: sms, public_url: config.publicUrl, app_ready: !!(config.apkUrl || config.apkPath) };
  });
  // ---------- the bell: for the ward, or for the municipality ----------
  app.get("/bell", async (req) => ({ notices: await bell((await staffOf(req)).ward_id) }));
  app.post("/bell/read", async (req) => { await readBell((await staffOf(req)).ward_id); return { ok: true }; });

  // ---------- asking the municipality ----------
  app.get("/services", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    return { requests: await sql`select r.id, r.kind, r.qty, r.urgent, r.note, r.status, r.answer, r.created_at, r.updated_at, s.name as asked_by
      from service_requests r left join staff s on s.id = r.created_by where r.ward_id = ${ward_id} order by r.created_at desc limit 100` };
  });
  // ---------- collections received from the municipality ----------
  app.get("/collections", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const [ward] = await sql<{ municipality: string }[]>`select municipality from wards where id = ${ward_id}`;
    const senderFallback = ward?.municipality || config.municipality;
    const collections = await sql`
      select m.id::text, m.item, m.qty, m.note, m.at, m.service_request_id, m.received_at,
             coalesce(nullif(w.municipality, ''), ${senderFallback}) as sender_municipality,
             s.name as sent_by, rb.name as received_by,
             r.kind as request_kind,
             (m.item in ('food', 'water', 'shelter', 'medicine')) as in_ward_stock
        from supply_moves m
        join wards w on w.id = m.ward_id
        left join staff s on s.id = m.created_by
        left join staff rb on rb.id = m.received_by
        left join service_requests r on r.id = m.service_request_id
       where m.direction = 'out' and m.ward_id = ${ward_id}
       order by (m.received_at is not null), m.id desc
       limit 200`;
    const totals = await sql`
      select m.item,
             sum(m.qty)::int as total,
             coalesce(sum(m.qty) filter (where m.received_at is null), 0)::int as pending,
             coalesce(sum(m.qty) filter (where m.received_at is not null), 0)::int as received
        from supply_moves m
       where m.direction = 'out' and m.ward_id = ${ward_id}
       group by m.item
       order by m.item`;
    return { municipality: senderFallback, totals, collections };
  });
  app.post<{ Params: { id: string } }>("/collections/:id/receive", LIMITS.mutation, async (req) => {
    const staff = await wardStaffOf(req);
    const moveId = z.string().regex(/^\d+$/).parse(req.params.id);
    await sql.begin(async (tx) => {
      const [m] = await tx<{ id: string; item: string; qty: number; service_request_id: string | null }[]>`
        update supply_moves
           set received_at = now(), received_by = ${staff.id}
         where id = ${moveId}::bigint and ward_id = ${staff.ward_id} and direction = 'out' and received_at is null
        returning id::text, item, qty, service_request_id`;
      if (!m) throw new AppError(409, "ALREADY_CHANGED");
      if (m.service_request_id) {
        await tx`update service_requests set status = 'done', updated_at = now() where id = ${m.service_request_id} and ward_id = ${staff.ward_id} and status in ('accepted','sent')`;
      }
      const [w] = await tx<{ name_ne: string; name_en: string }[]>`select name_ne, name_en from wards where id = ${staff.ward_id}`;
      await tellStaff(tx, null, {
        title_ne: `${w.name_ne}: सामान प्राप्त भयो`,
        title_en: `${w.name_en} confirmed supplies received`,
        body: `${m.item.replace("_", " ")}: ${m.qty}`,
        link: "/supplies",
      });
      await audit(tx, staff.ward_id, staff.id, "collection_received", { move_id: m.id, item: m.item, qty: m.qty });
      await announce({ type: "municipality" }, tx);
      await announce({ type: "changed", ward_id: staff.ward_id, what: "help" }, tx);
    });
    return { ok: true };
  });

  app.post("/services", LIMITS.mutation, async (req, reply) => {
    const staff = await wardStaffOf(req);
    const b = z.object({ kind: z.enum(SERVICES), qty: z.number().int().min(1).max(100_000).nullish(), urgent: z.boolean().default(false), note: z.string().trim().max(500).default("") }).parse(req.body);
    await sql.begin(async (tx) => {
      const [w] = await tx<{ name_ne: string; name_en: string }[]>`select name_ne, name_en from wards where id = ${staff.ward_id}`;
      const [r] = await tx<{ id: string }[]>`insert into service_requests (ward_id, kind, qty, urgent, note, created_by) values (${staff.ward_id}, ${b.kind}, ${b.qty ?? null}, ${b.urgent}, ${b.note}, ${staff.id}) returning id`;
      await audit(tx, staff.ward_id, staff.id, "service_requested", { id: r.id, kind: b.kind, qty: b.qty });
      await tellStaff(tx, null, { level: b.urgent ? "danger" : "warning", title_ne: `${w.name_ne}: सेवा माग`, title_en: `${w.name_en} asks for help`, body: b.note, link: "/requests" });
      await announce({ type: "municipality" }, tx);
    });
    reply.status(201);
    return { ok: true };
  });
  app.post<WithId>("/services/:id/done", LIMITS.mutation, async (req) => { // only the ward knows whether it arrived
    const staff = await wardStaffOf(req);
    const reqId = id.parse(req.params.id);
    await sql.begin(async (tx) => {
      const done = await tx`update service_requests set status = 'done', updated_at = now() where id = ${reqId} and ward_id = ${staff.ward_id} and status in ('accepted','sent')`;
      if (!done.count) throw new AppError(409, "ALREADY_CHANGED");
      await tx`update supply_moves set received_at = now(), received_by = ${staff.id} where service_request_id = ${reqId} and ward_id = ${staff.ward_id} and direction = 'out' and received_at is null`;
      await tellStaff(tx, null, { title_ne: "वडाले सेवा पाएको भन्यो", title_en: "A ward confirmed that help arrived", link: "/requests" });
      await announce({ type: "municipality" }, tx);
    });
    return { ok: true };
  });

  app.get("/live", {
    websocket: true,
    preValidation: async (req) => { (req as unknown as { staff: Staff }).staff = await staffOf(req); },
  }, (ws, req) => {
    const staff = (req as unknown as { staff: Staff }).staff;
    addDashboard(ws, staff.ward_id, staff.role === "super_admin");
  });

  // ---------- overview ----------
  app.get("/overview", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const [ward] = await sql`select risk_level, risk, risk_at, forecast, forecast_at from wards where id = ${ward_id}`;
    const [people] = await sql`
      select count(*)::int as people, coalesce(sum(members), 0)::int as members, count(*) filter (where sample)::int as sample,
             count(*) filter (where exists (select 1 from devices d where d.person_id = p.id))::int as with_app,
             count(*) filter (where verification_status = 'verified')::int as verified,
             count(*) filter (where verification_status = 'pending')::int as pending_verification,
             count(*) filter (where verification_status = 'rejected')::int as rejected,
             count(*) filter (where verification_status = 'verified' and exists (select 1 from devices d where d.person_id = p.id))::int as verified_with_app,
             count(*) filter (where verification_status = 'verified' and not exists (select 1 from devices d where d.person_id = p.id))::int as verified_without_app,
             count(*) filter (where not exists (select 1 from devices d where d.person_id = p.id))::int as without_app
        from people p where ward_id = ${ward_id}`;
    const [help] = await sql`
      select count(*) filter (where status = 'new')::int as new, count(*) filter (where status = 'new' and kind in ('rescue','medical'))::int as urgent,
             count(*) filter (where status in ('on_the_way','delivered'))::int as moving, count(*) filter (where status = 'received')::int as received
        from help_requests where ward_id = ${ward_id}`;
    const [collections] = await sql`
      select count(*)::int as total, count(*) filter (where received_at is null)::int as pending
        from supply_moves where direction = 'out' and ward_id = ${ward_id}`;
    return { ward, people, help, collections, stations: await stationsOf(ward_id), alerts: await alertList(ward_id, 5) };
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

  app.get("/alerts", async (req) => ({ alerts: await alertList((await wardStaffOf(req)).ward_id, 100) }));
  app.get<WithId>("/alerts/:id", async (req) => {
    const { ward_id } = await wardStaffOf(req);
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
    const { ward_id } = await wardStaffOf(req);
    return preview(ward_id, z.object({ area_ids: z.array(id).nullable() }).parse(req.body).area_ids);
  });
  app.post("/alerts", LIMITS.alertSend, async (req, reply) => {
    const staff = await wardStaffOf(req);
    reply.status(201);
    return sendAlert(staff, Alert.parse(req.body));
  });
  app.post<WithId>("/alerts/:id/cancel", async (req) => { await cancelAlert(await wardStaffOf(req), id.parse(req.params.id)); return { ok: true }; });
  app.post<WithId>("/alerts/:id/remind", LIMITS.mutation, async (req) =>
    remind(await wardStaffOf(req), id.parse(req.params.id), z.object({ channel: z.enum(["sms", "call"]) }).parse(req.body).channel));
  app.post("/voice", LIMITS.voiceUpload, async (req, reply) => {
    const { ward_id } = await wardStaffOf(req);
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
    const { ward_id } = await wardStaffOf(req);
    const [ward] = await sql`select risk_level, risk, risk_at, forecast, forecast_at from wards where id = ${ward_id}`;
    const readings = await sql`
      select r.station_id, r.measured_at as at, r.value from readings r join ward_stations x on x.station_id = r.station_id
       where x.ward_id = ${ward_id} and r.measured_at > now() - interval '72 hours' order by r.measured_at`;
    return { ward, stations: await stationsOf(ward_id), readings };
  });
  app.post("/rivers/refresh", LIMITS.riverRefresh, async (req) => {
    await wardStaffOf(req);
    await addJob("rivers", {});
    await addJob("forecast", {});
    return { ok: true };
  });
  app.get("/stations", async (req) => { // to choose from, nearest first
    const { ward_id } = await wardStaffOf(req);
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
    const { ward_id } = await wardStaffOf(req);
    const requests = await sql`
      select h.id, h.kind, h.people_count, h.note, h.lat, h.lng, h.accuracy, h.place_at, h.status, h.qty, h.handled_by, h.not_received, h.created_at, h.updated_at, h.organisation_id, h.acknowledged_at,
             coalesce((select json_agg(json_build_object('from_ward', m.from_ward, 'body', m.body, 'at', m.at) order by m.id) from help_messages m where m.help_id = h.id), '[]') as messages,
             p.id as person_id, p.tole, p.name, p.phone, p.special, p.members, ar.name_ne as area_ne, ar.name_en as area_en, (select name from organisations o where o.id = h.organisation_id) as organisation
        from help_requests h join people p on p.id = h.person_id left join areas ar on ar.id = p.area_id
       where h.ward_id = ${ward_id} and (h.status in ('new','on_the_way','delivered') or h.updated_at > now() - interval '7 days')
       order by case when h.status = 'new' then 0 when h.status in ('on_the_way','delivered') then 1 else 2 end,
                case when h.kind in ('rescue','medical') then 0 else 1 end, h.not_received desc, cardinality(p.special) desc, h.created_at limit 500`;
    return { requests, organisations: await stockOf(ward_id) };
  });
  app.post("/help", async (req, reply) => { // for a family that called or came to the office
    const staff = await wardStaffOf(req);
    const b = z.object({ person_id: id, kind: z.enum(["rescue", "medical", ...ITEMS]), people_count: z.number().int().min(1).max(200), note: z.string().trim().max(500).default("") }).parse(req.body);
    const [person] = await sql`select 1 from people where id = ${b.person_id} and ward_id = ${staff.ward_id}`;
    if (!person) throw notFound();
    await sql`insert into help_requests (id, ward_id, person_id, kind, people_count, note, acknowledged_at) values (${randomUUID()}, ${staff.ward_id}, ${b.person_id}, ${b.kind}, ${b.people_count}, ${b.note}, now())`;
    const [ne, en] = ITEM_WORDS[b.kind];
    await tellPerson(sql, b.person_id, "help", { title_ne: "वडाले तपाईंको माग लेख्यो", title_en: "The ward wrote down your request", body_ne: ne, body_en: en });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "help" });
    reply.status(201);
    return { ok: true };
  });
  // "We have read it": the family knows it is not forgotten, before anybody is sent.
  app.post<WithId>("/help/:id/acknowledge", async (req) => {
    const staff = await wardStaffOf(req);
    await sql.begin(async (tx) => {
      const [h] = await tx<{ person_id: string; kind: string }[]>`
        update help_requests set acknowledged_at = now() where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id} and status = 'new' and acknowledged_at is null returning person_id, kind`;
      if (!h) throw new AppError(409, "ALREADY_CHANGED");
      const [ne, en] = ITEM_WORDS[h.kind];
      await tellPerson(tx, h.person_id, "help", { title_ne: "वडाले तपाईंको माग हेर्‍यो", title_en: "The ward has read your request", body_ne: `${ne}: वडाले व्यवस्था गर्दैछ।`, body_en: `${en}: the ward is arranging it.` });
      await announce({ type: "changed", ward_id: staff.ward_id, what: "help" }, tx);
      await announce({ type: "person", person_id: h.person_id }, tx);
    });
    return { ok: true };
  });
  app.post<WithId>("/help/:id/messages", async (req, reply) => {
    const staff = await wardStaffOf(req);
    const { body } = z.object({ body: z.string().trim().min(1).max(500) }).parse(req.body);
    await sql.begin(async (tx) => {
      const [h] = await tx<{ id: string; person_id: string }[]>`select id, person_id from help_requests where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}`;
      if (!h) throw notFound();
      await tx`insert into help_messages (help_id, from_ward, body) values (${h.id}, true, ${body})`;
      await tellPerson(tx, h.person_id, "help", { title_ne: "वडाको सन्देश", title_en: "Message from the ward", body_ne: body, body_en: body });
      await announce({ type: "changed", ward_id: staff.ward_id, what: "help" }, tx);
      await announce({ type: "person", person_id: h.person_id }, tx);
    });
    reply.status(201);
    return { ok: true };
  });
  app.patch<WithId>("/help/:id", async (req) => {
    const staff = await wardStaffOf(req);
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
      const [org] = b.organisation_id ? await tx<{ name: string }[]>`select name from organisations where id = ${b.organisation_id}` : [];
      const [ne, en] = ITEM_WORDS[h.kind], who = [org?.name, b.handled_by].filter(Boolean).join(", ");
      await tellPerson(tx, h.person_id, "help", {
        on_the_way: { title_ne: `मद्दत बाटोमा छ: ${ne}`, title_en: `Help is on the way: ${en}`, body_ne: `${who} आउँदैछ।`, body_en: `${who} is coming.` },
        delivered: { title_ne: `वडाले पुर्‍याइयो भन्छ: ${ne}`, title_en: `The ward says it arrived: ${en}`, body_ne: "पाउनुभयो? एप खोलेर भन्नुहोस्।", body_en: "Did you get it? Open the app and say so." },
        cancelled: { title_ne: `वडाले माग रद्द गर्‍यो: ${ne}`, title_en: `The ward cancelled the request: ${en}`, body_ne: "अझै चाहिन्छ भने फेरि माग्नुहोस् वा वडामा फोन गर्नुहोस्।", body_en: "If you still need it, ask again or call the ward." },
      }[b.status]);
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
    const staff = await wardStaffOf(req);
    const b = z.object({ item: z.enum(ITEMS), qty: z.number().int().min(0).max(100_000) }).parse(req.body);
    const done = await sql`
      insert into stock (organisation_id, item, qty) select id, ${b.item}, ${b.qty} from organisations where id = ${id.parse(req.params.id)} and ward_id = ${staff.ward_id}
      on conflict (organisation_id, item) do update set qty = excluded.qty`;
    if (!done.count) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "stock_set", { organisation_id: req.params.id, ...b });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "help" });
    return { ok: true };
  });

  // ---------- people & resident verification ----------
  app.get("/people", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const q = z.object({
      q: z.string().max(60).default(""),
      area: id.optional(),
      app: z.enum(["yes", "no"]).optional(),
      verification: z.enum(["unverified", "pending", "verified", "rejected"]).optional(),
    }).parse(req.query);
    const like = `%${q.q.replace(/[%_\\]/g, "\\$&")}%`;
    return { people: await sql`
      select p.id, p.name, p.phone, p.phone_verified, p.members, p.special, p.sample, p.area_id, p.created_at,
             p.verification_status, p.id_type, p.id_number, p.address_note, p.verification_note, p.verified_at, p.source,
             p.email, p.tole, p.household, exists (select 1 from person_photos f where f.person_id = p.id) as has_photo,
             a.name_ne as area_ne, a.name_en as area_en, d.last_seen_at, d.id is not null as with_app,
             exists (select 1 from identity_documents idc where idc.person_id = p.id and idc.side = 'front') as has_front_doc,
             exists (select 1 from identity_documents idc where idc.person_id = p.id and idc.side = 'back') as has_back_doc
        from people p
        left join areas a on a.id = p.area_id
        left join lateral (select id, last_seen_at from devices where person_id = p.id order by last_seen_at desc limit 1) d on true
       where p.ward_id = ${ward_id}
         and (p.name ilike ${like} or p.phone like ${like} or coalesce(p.id_number, '') ilike ${like})
         ${q.area ? sql`and p.area_id = ${q.area}` : sql``}
         ${q.app ? (q.app === "yes" ? sql`and d.id is not null` : sql`and d.id is null`) : sql``}
         ${q.verification ? sql`and p.verification_status = ${q.verification}` : sql``}
       order by case p.verification_status when 'pending' then 0 when 'verified' then 1 when 'unverified' then 2 else 3 end, p.name
       limit 500` };
  });
  app.get<WithDoc>("/people/:id/documents/:side", async (req, reply) => {
    const staff = await wardStaffOf(req);
    const personId = id.parse(req.params.id);
    const side = z.enum(["front", "back"]).parse(req.params.side);
    const [doc] = await sql<{ mime: string; data: Buffer }[]>`
      select mime, data from identity_documents where person_id = ${personId} and ward_id = ${staff.ward_id} and side = ${side}`;
    if (!doc) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "document_viewed", { person_id: personId, side });
    return reply
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Disposition", `inline; filename="${side}"`)
      .type(doc.mime)
      .send(doc.data);
  });
  app.get<WithId>("/people/:id/photo", async (req, reply) => {
    const { ward_id } = await wardStaffOf(req);
    const [photo] = await sql<{ jpeg: Buffer }[]>`select f.jpeg from person_photos f join people p on p.id = f.person_id where p.id = ${id.parse(req.params.id)} and p.ward_id = ${ward_id}`;
    if (!photo) throw notFound();
    return reply.header("Cache-Control", "private, no-store").type("image/jpeg").send(photo.jpeg);
  });
  app.post<WithId>("/people/:id/verify", LIMITS.mutation, async (req) => {
    const staff = await wardStaffOf(req);
    const personId = id.parse(req.params.id);
    const b = z.object({
      action: z.enum(["verify", "reject"]),
      note: z.string().trim().max(400).default(""),
      area_id: id.nullish(),
      delete_documents: z.boolean().default(false),
    }).parse(req.body);
    const nextStatus = b.action === "verify" ? "verified" : "rejected";
    await sql.begin(async (tx) => {
      const [p] = await tx<{ id: string; phone: string; name: string; sample: boolean }[]>`
        select id, phone, name, sample from people where id = ${personId} and ward_id = ${staff.ward_id} for update`;
      if (!p) throw notFound();
      if (b.area_id) {
        const [a] = await tx`select 1 from areas where id = ${b.area_id} and ward_id = ${staff.ward_id}`;
        if (!a) throw notFound();
      }
      await tx`
        update people
           set verification_status = ${nextStatus},
               verification_note = ${b.note || null},
               verified_by = ${staff.id},
               verified_at = now()
               ${b.area_id !== undefined ? sql`, area_id = ${b.area_id}` : sql``}
         where id = ${personId}`;
      if (b.delete_documents) {
        await tx`delete from identity_documents where person_id = ${personId} and ward_id = ${staff.ward_id}`;
      }
      await audit(tx, staff.ward_id, staff.id, b.action === "verify" ? "person_verified" : "person_rejected", {
        person_id: personId, note: b.note || undefined, deleted_docs: b.delete_documents,
      });
      await announce({ type: "changed", ward_id: staff.ward_id, what: "people" }, tx);
      await announce({ type: "person", person_id: personId }, tx);
      await tellPerson(tx, personId, "profile", b.action === "verify"
        ? { title_ne: "तपाईंको परिचय प्रमाणित भयो", title_en: "Your identity is verified", body_ne: "वडा कार्यालयले जाँच गर्‍यो।", body_en: "The ward office has checked it." }
        : { title_ne: "परिचय प्रमाणित भएन", title_en: "Your identity was not accepted", body_ne: b.note || "फोटो फेरि पठाउनुहोस्।", body_en: b.note || "Please send the photos again." });
    });
    if (config.sms && await isSmsEnabled()) {
      const [p] = await sql<{ phone: string; sample: boolean }[]>`select phone, sample from people where id = ${personId}`;
      if (p && !p.sample) {
        const msg = b.action === "verify"
          ? "Suniyo: तपाईंको वडा दर्ता प्रमाणित भयो। अब बाढी सूचना र मद्दत सेवा सक्रिय छ।"
          : `Suniyo: तपाईंको वडा दर्ता अस्वीकृत भयो।${b.note ? ` कारण: ${b.note}` : ""}`;
        await sendSms(p.phone, msg.slice(0, 320)).catch(() => {});
      }
    }
    return { ok: true, verification_status: nextStatus };
  });
  app.delete<WithId>("/people/:id/documents", async (req) => {
    const staff = await wardStaffOf(req);
    const personId = id.parse(req.params.id);
    const done = await sql`delete from identity_documents where person_id = ${personId} and ward_id = ${staff.ward_id}`;
    if (!done.count) throw notFound();
    await audit(sql, staff.ward_id, staff.id, "document_deleted", { person_id: personId });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "people" });
    return { ok: true };
  });
  app.post<WithId>("/people/:id/link-code", async (req) => {
    const staff = await wardStaffOf(req);
    const personId = id.parse(req.params.id);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const [p] = await sql<{ phone: string }[]>`
      select phone from people where id = ${personId} and ward_id = ${staff.ward_id}`;
    if (!p) throw notFound();
    await sql`update people set link_code_hash = ${sha(p.phone + code)}, link_code_tries = 0 where id = ${personId}`;
    await audit(sql, staff.ward_id, staff.id, "link_code_issued", { person_id: personId });
    return { link_code: code };
  });
  app.post<WithId>("/people/:id/sms", LIMITS.directSms, async (req) => {
    const staff = await wardStaffOf(req);
    const personId = id.parse(req.params.id);
    const b = z.object({ text: z.string().trim().min(3).max(460) }).parse(req.body);
    const [p] = await sql<{ phone: string; sample: boolean }[]>`select phone, sample from people where id = ${personId} and ward_id = ${staff.ward_id}`;
    if (!p) throw notFound();
    if (p.sample) return { ok: true, sample: true };
    if (!config.sms) throw new AppError(409, "SMS_NOT_CONNECTED");
    if (!(await isSmsEnabled())) throw new AppError(409, "SMS_DISABLED");
    if (!(await sendSms(p.phone, b.text))) throw new AppError(409, "SMS_DISABLED");
    await audit(sql, staff.ward_id, staff.id, "direct_sms_sent", { person_id: personId });
    return { ok: true };
  });
  app.post("/people", LIMITS.mutation, async (req, reply) => { // one person or a whole list, for homes without a smartphone
    const staff = await wardStaffOf(req);
    const { people } = z.object({ people: z.array(Person).min(1).max(5000) }).parse(req.body);
    const rows = [...new Map(people.map((p) => [p.phone, p])).values()];
    const added = await sql`
      insert into people (ward_id, area_id, name, phone, members, special, verification_status, verified_by, verified_at, source)
      select ${staff.ward_id}, a.id, r.name, r.phone, r.members, array(select jsonb_array_elements_text(r.special)),
             r.verification_status, case when r.verification_status = 'verified' then ${staff.id}::uuid else null end,
             case when r.verification_status = 'verified' then now() else null end, 'ward_office'
        from jsonb_to_recordset(${sql.json(rows as never)}) as r(name text, phone text, area_id uuid, members int, special jsonb, verification_status text)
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

  // ---------- outreach campaigns (SMS & phone calls for non-app / unverified residents) ----------
  const campaignList = (ward_id: string, limit: number, only?: string) => sql`
    select c.id, c.title, c.message_ne, c.message_en, c.audience, c.area_ids, c.voice_id is not null as has_voice,
           c.sms, c.call, c.created_at, (select name from staff s where s.id = c.created_by) as sent_by,
           (select count(distinct m.person_id)::int from campaign_messages m where m.campaign_id = c.id) as people,
           (select json_object_agg(k, n) from (select channel || '_' || status as k, count(*)::int as n from campaign_messages m where m.campaign_id = c.id group by 1) x) as messages
      from campaigns c
     where c.ward_id = ${ward_id} ${only ? sql`and c.id = ${only}` : sql``}
     order by c.created_at desc limit ${limit}`;

  app.get("/campaigns", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const [stats] = await sql`
      select count(*)::int as total,
             count(*) filter (where p.verification_status = 'verified')::int as verified,
             count(*) filter (where p.verification_status = 'pending')::int as pending_verification,
             count(*) filter (where p.verification_status = 'unverified')::int as unverified,
             count(*) filter (where exists (select 1 from devices d where d.person_id = p.id))::int as with_app,
             count(*) filter (where p.verification_status = 'verified' and exists (select 1 from devices d where d.person_id = p.id))::int as verified_with_app,
             count(*) filter (where p.verification_status = 'verified' and not exists (select 1 from devices d where d.person_id = p.id))::int as verified_without_app,
             count(*) filter (where not exists (select 1 from devices d where d.person_id = p.id))::int as without_app
        from people p where p.ward_id = ${ward_id}`;
    return { stats, campaigns: await campaignList(ward_id, 50) };
  });
  app.post("/campaigns/preview", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const b = z.object({
      audience: z.enum(["without_app", "verified_without_app", "unverified", "pending_verification", "all_non_verified"]),
      area_ids: z.array(id).nullable(),
    }).parse(req.body);
    return previewCampaign(ward_id, b.audience, b.area_ids);
  });
  app.post("/campaigns", LIMITS.campaignSend, async (req, reply) => {
    const staff = await wardStaffOf(req);
    reply.status(201);
    return sendCampaign(staff, Campaign.parse(req.body));
  });
  app.get("/campaigns/targets", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const q = z.object({
      audience: z.enum(["without_app", "verified_without_app", "unverified", "pending_verification", "all_non_verified"]).default("without_app"),
    }).parse(req.query);
    const filter = {
      without_app: sql`not exists (select 1 from devices d where d.person_id = p.id)`,
      verified_without_app: sql`p.verification_status = 'verified' and not exists (select 1 from devices d where d.person_id = p.id)`,
      unverified: sql`p.verification_status = 'unverified'`,
      pending_verification: sql`p.verification_status = 'pending'`,
      all_non_verified: sql`(p.verification_status <> 'verified' or not exists (select 1 from devices d where d.person_id = p.id))`,
    }[q.audience];
    return {
      targets: await sql`
        select p.id, p.name, p.phone, p.members, p.sample, p.verification_status,
               a.name_ne as area_ne, a.name_en as area_en,
               exists (select 1 from devices d where d.person_id = p.id) as with_app
          from people p left join areas a on a.id = p.area_id
         where p.ward_id = ${ward_id} and ${filter}
         order by p.sample, p.name limit 2000`,
    };
  });
  app.get<WithId>("/campaigns/:id", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    const [campaign] = await campaignList(ward_id, 1, id.parse(req.params.id));
    if (!campaign) throw notFound();
    const recipients = await sql`
      select p.id, p.name, p.phone, p.members, p.sample, p.verification_status,
             a.name_ne as area_ne, a.name_en as area_en,
             exists (select 1 from devices d where d.person_id = p.id) as with_app,
             json_object_agg(m.channel, m.status) as messages
        from campaign_messages m
        join people p on p.id = m.person_id
        left join areas a on a.id = p.area_id
       where m.campaign_id = ${campaign.id}
       group by p.id, a.name_ne, a.name_en
       order by p.sample, p.name limit 2000`;
    return { campaign, recipients };
  });

  // ---------- settings ----------
  app.get("/settings", async (req) => {
    const { ward_id } = await wardStaffOf(req);
    return {
      shelters: await sql`select id, name_ne, name_en, lat, lng, capacity from shelters where ward_id = ${ward_id} order by name_en`,
      contacts: await sql`select id, name_ne, name_en, phone, sort from contacts where ward_id = ${ward_id} order by sort, name_en`,
      staff: await sql`select id, name, email, phone, role from staff where ward_id = ${ward_id} order by name`,
      log: await sql`select l.id, l.at, l.action, l.detail, s.name as staff from audit_log l left join staff s on s.id = l.staff_id where l.ward_id = ${ward_id} order by l.id desc limit 50`,
    };
  });
  app.patch("/ward", async (req) => {
    const staff = await adminOf(req);
    const b = z.object({
      name_ne: name, name_en: name, office_address: z.string().trim().max(200).default(""),
      phone: z.string().trim().max(20).nullable(), lat: z.number().min(26).max(31), lng: z.number().min(80).max(89),
      rain_watch_mm: z.number().int().min(10).max(500),
    }).parse(req.body);
    await sql`
      update wards
         set name_ne = ${b.name_ne}, name_en = ${b.name_en}, office_address = ${b.office_address},
             phone = ${b.phone}, lat = ${b.lat}, lng = ${b.lng}, forecast_at = null, rain_watch_mm = ${b.rain_watch_mm}
       where id = ${staff.ward_id}`;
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
  app.post("/password", LIMITS.passwordChange, async (req, reply) => {
    const staff = await staffOf(req);
    const b = z.object({ old: z.string().max(200), new: z.string().min(10).max(200) }).parse(req.body);
    const [row] = await sql<{ password_hash: string }[]>`select password_hash from staff where id = ${staff.id}`;
    if (!(await checkPassword(b.old, row.password_hash))) throw new AppError(400, "WRONG_LOGIN");
    await sql`update staff set password_hash = ${await hashPassword(b.new)} where id = ${staff.id}`;
    await sql`delete from staff_sessions where staff_id = ${staff.id}`; // signs out every other browser
    await startSession(reply, staff.id);
    return { ok: true };
  });
  // ---------- SMS forwarding kill-switch ----------
  app.get("/sms-settings", async (req) => {
    await staffOf(req);
    const settings = await getSmsSettings();
    return { smsEnabled: settings.enabled, ...settings };
  });
  app.put("/sms-settings", LIMITS.smsSwitch, async (req) => {
    const staff = await staffOf(req);
    if (staff.role === "officer") throw new AppError(403, "ADMIN_ONLY");
    const b = z.object({ enabled: z.boolean(), confirm: z.string().optional() }).parse(req.body);
    // Turning OFF is instant (1 click). Turning ON strictly requires typing YES.
    if (b.enabled && b.confirm?.trim().toUpperCase() !== "YES") {
      throw new AppError(400, "SMS_CONFIRM_REQUIRED");
    }
    const settings = await setSmsEnabled(b.enabled, staff.id);
    return { ok: true, smsEnabled: settings.enabled, ...settings };
  });
  app.post("/test-sms", LIMITS.testSms, async (req) => {
    const staff = await staffOf(req);
    if (staff.role === "officer") throw new AppError(403, "ADMIN_ONLY");
    const b = z.object({ phone: mobile }).parse(req.body);
    if (!config.sms) throw new AppError(409, "SMS_NOT_CONNECTED");
    if (!(await isSmsEnabled())) throw new AppError(409, "SMS_DISABLED");
    const sent = await sendSms(b.phone, "Suniyo: यो परीक्षण SMS हो। This is a test.");
    if (!sent) throw new AppError(409, "SMS_DISABLED");
    await audit(sql, staff.ward_id, staff.id, "test_sms");
    // The phone needs a few seconds. Wait for it, so that "sent" is true.
    let result: SmsResult = sent.waiting ? "handed" : "sent";
    for (let i = 0; i < 6 && result === "handed"; i++) { await new Promise((r) => setTimeout(r, 2000)); result = await resultOf(sent.id!).catch(() => "handed" as const); }
    if (result === "failed") throw new AppError(409, "SMS_PHONE_PROBLEM");
    return { ok: true, result };
  });
  // The phone that sends the SMS: is it there, and how many are left?
  app.get("/sms-gateway", async (req) => {
    await staffOf(req);
    if (config.sms?.kind !== "textbee") return { gateway: null };
    return { gateway: await gateway() };
  });
}
