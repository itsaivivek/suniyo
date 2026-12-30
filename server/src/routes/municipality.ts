import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { superAdminOf } from "../auth.ts";
import { audit, sql, type Sql } from "../db.ts";
import { AppError, notFound } from "../errors.ts";
import { addJob } from "../jobs.ts";
import { announce } from "../live.ts";
import { tellStaff } from "../notices.ts";
import { LIMITS } from "../rateLimit.ts";

// The municipality before and during a flood: rivers and weather of every ward, the store of relief goods,
// who gave what, what each ward asks for, and messages down to the wards.
const id = z.uuid();
type WithId = { Params: { id: string } };
const ITEMS = ["food", "water", "shelter", "medicine", "blanket", "clothes", "life_jacket", "boat", "hygiene"] as const;
const WARD_ITEMS = ["food", "water", "shelter", "medicine"]; // the ones a ward hands out itself
const CHECKS = ["shelters", "boats", "volunteers", "drill", "drains", "contacts", "health", "stock"] as const;
const qty = z.number().int().min(1).max(1_000_000);
const note = z.string().trim().max(300).default("");

// Out of the store, one at a time, never below zero. What a ward can hand out itself lands in its own stock.
async function sendOut(tx: Sql, staff_id: string, x: { item: string; qty: number; ward_id: string | null; partner_id: string | null; note: string; service_request_id?: string }) {
  await tx`select pg_advisory_xact_lock(724003)`;
  const [{ left }] = await tx<{ left: number }[]>`select coalesce(sum(case direction when 'in' then qty else -qty end), 0)::int as left from supply_moves where item = ${x.item}`;
  if (left < x.qty) throw new AppError(409, "NOT_ENOUGH_STOCK");
  await tx`insert into supply_moves (direction, item, qty, partner_id, ward_id, service_request_id, note, created_by)
    values ('out', ${x.item}, ${x.qty}, ${x.partner_id}, ${x.ward_id}, ${x.service_request_id ?? null}, ${x.note}, ${staff_id})`;
  if (x.ward_id && WARD_ITEMS.includes(x.item)) {
    await tx`insert into organisations (ward_id, name) values (${x.ward_id}, 'नगरपालिका (Municipality)') on conflict do nothing`;
    await tx`insert into stock (organisation_id, item, qty) select id, ${x.item}, ${x.qty} from organisations where ward_id = ${x.ward_id} and name = 'नगरपालिका (Municipality)'
      on conflict (organisation_id, item) do update set qty = stock.qty + excluded.qty`;
    await announce({ type: "changed", ward_id: x.ward_id, what: "help" }, tx);
  }
}

export async function municipalityRoutes(app: FastifyInstance) {
  // ---------- before the flood ----------
  app.get("/readiness", async (req) => {
    await superAdminOf(req);
    const wards = await sql`
      select w.id, w.ward_number, w.name_ne, w.name_en, w.lat, w.lng, w.risk_level, w.risk, w.risk_at, w.forecast_at,
             (select coalesce(sum((r->>'mm')::float8), 0) from jsonb_array_elements(w.forecast->'rain') r where (r->>'time')::timestamptz < now() + interval '24 hours') as rain_24h,
             (select coalesce(sum((r->>'mm')::float8), 0) from jsonb_array_elements(w.forecast->'rain') r) as rain_72h,
             (select json_agg(json_build_object('day', r->>'day', 'flow', round((r->>'flow')::numeric))) from jsonb_array_elements(w.forecast->'river') r where (r->>'day')::date >= current_date) as flow,
             (select coalesce(sum(capacity), 0)::int from shelters s where s.ward_id = w.id) as shelter_room,
             (select coalesce(sum(members), 0)::int from people p where p.ward_id = w.id) as members,
             (select count(*)::int from people p where p.ward_id = w.id and cardinality(p.special) > 0) as special_homes
        from wards w where w.status = 'approved' order by case w.risk_level when 'danger' then 0 when 'warning' then 1 when 'watch' then 2 else 3 end, w.ward_number`;
    const stations = await sql`
      select s.id, s.kind, s.name, s.basin, s.lat, s.lng, s.warning_level, s.danger_level, s.value, s.value_1h, s.measured_at,
             coalesce(s.measured_at < now() - interval '3 hours', true) as old, array_agg(w.ward_number order by w.ward_number) as wards
        from stations s join ward_stations x on x.station_id = s.id join wards w on w.id = x.ward_id and w.status = 'approved'
       group by s.id order by s.kind desc, s.name`;
    const done = await sql<{ key: string }[]>`select key, done, note, updated_at from readiness`;
    return { wards, stations, checks: CHECKS.map((key) => done.find((d) => d.key === key) ?? { key, done: false, note: "", updated_at: null }) };
  });
  app.put("/readiness", async (req) => {
    const staff = await superAdminOf(req);
    const b = z.object({ key: z.enum(CHECKS), done: z.boolean(), note }).parse(req.body);
    await sql`insert into readiness ${sql(b)} on conflict (key) do update set done = excluded.done, note = excluded.note, updated_at = now()`;
    await audit(sql, null, staff.id, "readiness_changed", b);
    await announce({ type: "municipality" });
    return { ok: true };
  });
  app.post("/rivers/refresh", LIMITS.riverRefresh, async (req) => {
    await superAdminOf(req);
    await addJob("rivers", {});
    await addJob("forecast", {});
    return { ok: true };
  });

  // ---------- supplies ----------
  app.get("/supplies", async (req) => {
    await superAdminOf(req);
    return {
      store: await sql`select item, sum(case direction when 'in' then qty else -qty end)::int as left, coalesce(sum(qty) filter (where direction = 'in'), 0)::int as came, coalesce(sum(qty) filter (where direction = 'out'), 0)::int as went from supply_moves group by item`,
      partners: await sql`
        select p.*, coalesce((select json_object_agg(k, n) from (select direction || '_' || item as k, sum(qty)::int as n from supply_moves m where m.partner_id = p.id group by 1) x), '{}') as totals from partners p order by p.name`,
      moves: await sql`
        select m.id::text, m.direction, m.item, m.qty, m.note, m.at, m.received_at, rb.name as received_by,
               p.name as partner, w.ward_number, w.name_ne as ward_ne, w.name_en as ward_en, s.name as staff
          from supply_moves m
          left join partners p on p.id = m.partner_id
          left join wards w on w.id = m.ward_id
          left join staff s on s.id = m.created_by
          left join staff rb on rb.id = m.received_by
         order by m.id desc limit 200`,
    };
  });
  app.post("/partners", LIMITS.mutation, async (req, reply) => {
    const staff = await superAdminOf(req);
    const b = z.object({ name: z.string().trim().min(2).max(120), kind: z.enum(["red_cross", "scout", "security", "ngo", "government", "private", "other"]), contact: z.string().trim().max(120).default(""), phone: z.string().trim().max(20).default("") }).parse(req.body);
    const added = await sql`insert into partners ${sql(b)} on conflict (name) do nothing`;
    if (!added.count) throw new AppError(409, "NAME_TAKEN");
    await audit(sql, null, staff.id, "partner_added", { name: b.name });
    await announce({ type: "municipality" });
    reply.status(201);
    return { ok: true };
  });
  app.post("/supplies", LIMITS.mutation, async (req, reply) => {
    const staff = await superAdminOf(req);
    const b = z.object({ direction: z.enum(["in", "out"]), item: z.enum(ITEMS), qty, partner_id: id.nullable(), ward_id: id.nullable(), note }).parse(req.body);
    if (b.direction === "in" ? !b.partner_id : !b.partner_id === !b.ward_id) throw new AppError(400, "FROM_OR_TO");
    await sql.begin(async (tx) => {
      if (b.partner_id && !(await tx`select 1 from partners where id = ${b.partner_id}`).length) throw notFound();
      if (b.ward_id && !(await tx`select 1 from wards where id = ${b.ward_id} and status = 'approved'`).length) throw notFound();
      if (b.direction === "in") await tx`insert into supply_moves (direction, item, qty, partner_id, note, created_by) values ('in', ${b.item}, ${b.qty}, ${b.partner_id}, ${b.note}, ${staff.id})`;
      else await sendOut(tx, staff.id, b);
      if (b.ward_id) await tellStaff(tx, b.ward_id, { title_ne: "नगरपालिकाले सामान पठायो", title_en: "The municipality sent supplies", body: `${b.item.replace("_", " ")}: ${b.qty}`, link: "/services" });
      await audit(tx, b.ward_id, staff.id, `supplies_${b.direction}`, b);
      await announce({ type: "municipality" }, tx);
    });
    reply.status(201);
    return { ok: true };
  });

  // ---------- what the wards ask for ----------
  app.get("/services", async (req) => {
    await superAdminOf(req);
    return { requests: await sql`
      select r.id, r.ward_id, r.kind, r.qty, r.urgent, r.note, r.status, r.answer, r.created_at, r.updated_at, s.name as asked_by, w.ward_number, w.name_ne, w.name_en, w.phone
        from service_requests r join wards w on w.id = r.ward_id left join staff s on s.id = r.created_by
       order by case r.status when 'new' then 0 when 'accepted' then 1 when 'sent' then 2 else 3 end, r.urgent desc, r.created_at desc limit 300` };
  });
  app.post<WithId>("/services/:id", LIMITS.mutation, async (req) => {
    const staff = await superAdminOf(req);
    const b = z.object({ status: z.enum(["accepted", "sent", "declined"]), answer: note, from_store: qty.nullish() }).parse(req.body);
    await sql.begin(async (tx) => {
      const [r] = await tx<{ id: string; ward_id: string; kind: string; status: string }[]>`select id, ward_id, kind, status from service_requests where id = ${id.parse(req.params.id)} for update`;
      if (!r) throw notFound();
      if (!{ accepted: ["new"], sent: ["new", "accepted"], declined: ["new", "accepted"] }[b.status].includes(r.status)) throw new AppError(409, "ALREADY_CHANGED");
      if (b.status === "sent" && b.from_store) {
        if (!(ITEMS as readonly string[]).includes(r.kind)) throw new AppError(400, "CHECK_INPUT");
        await sendOut(tx, staff.id, { item: r.kind, qty: b.from_store, ward_id: r.ward_id, partner_id: null, note: b.answer, service_request_id: r.id });
      }
      await tx`update service_requests set status = ${b.status}, answer = ${b.answer}, updated_at = now() where id = ${r.id}`;
      const [title_ne, title_en] = { accepted: ["नगरपालिकाले माग स्वीकार गर्‍यो", "The municipality accepted your request"], sent: ["नगरपालिकाले पठायो", "The municipality has sent it"], declined: ["नगरपालिकाले माग मिलाउन सकेन", "The municipality could not do it"] }[b.status];
      await tellStaff(tx, r.ward_id, { level: b.status === "declined" ? "warning" : "info", title_ne, title_en, body: b.answer, link: "/services" });
      await audit(tx, r.ward_id, staff.id, `service_${b.status}`, { id: r.id, from_store: b.from_store });
      await announce({ type: "municipality" }, tx);
    });
    return { ok: true };
  });

  // ---------- a message to one ward, or to all ----------
  app.post("/messages", LIMITS.adminBroadcast, async (req, reply) => {
    const staff = await superAdminOf(req);
    const b = z.object({ ward_id: id.nullable(), urgent: z.boolean().default(false), body: z.string().trim().min(3).max(500) }).parse(req.body);
    const wards = await sql<{ id: string }[]>`select id from wards where status = 'approved' and (${b.ward_id}::uuid is null or id = ${b.ward_id})`;
    if (!wards.length) throw notFound();
    await sql.begin(async (tx) => {
      for (const w of wards) await tellStaff(tx, w.id, { level: b.urgent ? "danger" : "info", title_ne: "नगरपालिकाको सन्देश", title_en: "Message from the municipality", body: b.body, link: "/" });
      await audit(tx, b.ward_id, staff.id, "message_sent", { wards: wards.length });
    });
    reply.status(201);
    return { wards: wards.length };
  });
}
