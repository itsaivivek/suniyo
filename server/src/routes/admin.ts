import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { superAdminOf } from "../auth.ts";
import { config } from "../config.ts";
import { audit, sql, type Sql } from "../db.ts";
import { AppError, notFound } from "../errors.ts";
import { announce } from "../live.ts";
import { wardAt } from "../places.ts";
import { LIMITS } from "../rateLimit.ts";
import { sendSms } from "../senders.ts";
import { isSmsEnabled } from "../settings.ts";

const id = z.uuid();
type WithId = { Params: { id: string } };

const wardSummary = (where = sql``) => sql`
  select w.id, w.ward_number, w.municipality, w.name_ne, w.name_en, w.phone, w.office_address,
         w.municipality_id, w.lat, w.lng, w.status, w.profile, w.risk_level, w.contact_name, w.contact_email,
         w.review_note, w.reviewed_at, w.created_at,
         (select count(*)::int from staff s where s.ward_id = w.id) as staff_count,
         (select count(*)::int from areas a where a.ward_id = w.id) as areas_count,
         (select count(*)::int from people p where p.ward_id = w.id) as people_count,
         (select coalesce(sum(p.members), 0)::int from people p where p.ward_id = w.id) as members_count,
         (select count(*)::int from people p where p.ward_id = w.id and p.verification_status = 'verified') as verified_count,
         (select count(*)::int from people p where p.ward_id = w.id and p.verification_status = 'pending') as pending_people_count,
         (select count(*)::int from people p where p.ward_id = w.id and exists (select 1 from devices d where d.person_id = p.id)) as app_users_count,
         (select count(*)::int from people p where p.ward_id = w.id and p.verification_status = 'verified' and exists (select 1 from devices d where d.person_id = p.id)) as verified_app_users_count,
         (select count(*)::int from alerts al where al.ward_id = w.id and al.cancelled_at is null and al.expires_at > now()) as active_alerts_count,
         (select count(*)::int from help_requests h where h.ward_id = w.id and h.status = 'new') as open_help_count
    from wards w
    ${where}
   order by case w.status when 'pending' then 0 when 'approved' then 1 when 'suspended' then 2 when 'rejected' then 3 else 4 end,
            w.ward_number nulls last, w.created_at desc`;

// The office changes, the families stay: their tole is kept in words.
async function moveResidents(tx: Sql, from: string, to: string) {
  await tx`update people p set tole = a.name_ne from areas a where a.id = p.area_id and p.ward_id = ${from}`;
  await tx`update people set ward_id = ${to}, area_id = null where ward_id = ${from}`;
  await tx`update identity_documents set ward_id = ${to} where ward_id = ${from}`;
}

export async function adminRoutes(app: FastifyInstance) {
  app.get("/overview", async (req) => {
    await superAdminOf(req);
    const [wardCounts] = await sql`
      select count(*) filter (where status <> 'open')::int as total,
             count(*) filter (where status = 'pending')::int as pending,
             count(*) filter (where status = 'approved')::int as approved,
             count(*) filter (where status = 'rejected')::int as rejected,
             count(*) filter (where status = 'suspended')::int as suspended,
             count(*) filter (where status = 'open')::int as open
        from wards`;
    const [people] = await sql`
      select count(*)::int as total,
             coalesce(sum(p.members), 0)::int as members,
             count(*) filter (where p.verification_status = 'verified')::int as verified,
             count(*) filter (where p.verification_status = 'pending')::int as pending_verification,
             count(*) filter (where p.verification_status = 'rejected')::int as rejected,
             count(*) filter (where exists (select 1 from devices d where d.person_id = p.id))::int as with_app,
             count(*) filter (where p.verification_status = 'verified' and exists (select 1 from devices d where d.person_id = p.id))::int as verified_with_app,
             count(*) filter (where not exists (select 1 from devices d where d.person_id = p.id))::int as without_app
        from people p join wards w on w.id = p.ward_id where w.status = 'approved'`;
    const [activity] = await sql`
      select (select count(*)::int from alerts al join wards w on w.id = al.ward_id where w.status = 'approved' and al.cancelled_at is null and al.expires_at > now()) as active_alerts,
             (select count(*)::int from help_requests h join wards w on w.id = h.ward_id where w.status = 'approved' and h.status = 'new') as open_help,
             (select count(*)::int from help_requests h join wards w on w.id = h.ward_id where w.status = 'approved' and h.status = 'new' and h.kind in ('rescue','medical')) as urgent_help,
             (select count(*)::int from campaigns c join wards w on w.id = c.ward_id where w.status = 'approved') as campaigns,
             (select count(*)::int from service_requests where status = 'new') as new_services`;
    return {
      municipality: config.municipality,
      wards: wardCounts,
      people,
      activity,
      list: await wardSummary(sql`where w.status <> 'open'`),
    };
  });

  app.get("/wards", async (req) => {
    await superAdminOf(req);
    const q = z.object({
      status: z.enum(["all", "pending", "approved", "rejected", "suspended", "open"]).default("all"),
      q: z.string().max(80).default(""),
    }).parse(req.query);
    const like = `%${q.q.replace(/[%_\\]/g, "\\$&")}%`;
    const filters = [
      q.status !== "all" ? sql`w.status = ${q.status}` : sql`w.status <> 'open'`,
      q.q.trim()
        ? sql`(w.name_en ilike ${like} or w.name_ne ilike ${like} or w.municipality ilike ${like} or coalesce(w.contact_email, '') ilike ${like} or coalesce(w.contact_name, '') ilike ${like} or coalesce(w.ward_number::text, '') = ${q.q.trim()})`
        : sql`true`,
    ];
    return { wards: await wardSummary(sql`where ${filters[0]} and ${filters[1]}`) };
  });

  app.get<WithId>("/wards/:id", async (req) => {
    await superAdminOf(req);
    const wardId = id.parse(req.params.id);
    const [ward] = await wardSummary(sql`where w.id = ${wardId}`);
    if (!ward) throw notFound();
    const staff = await sql`
      select id, name, email, phone, role, created_at from staff where ward_id = ${wardId} order by role, name`;
    const areas = await sql`
      select id, name_ne, name_en, flood_risk from areas where ward_id = ${wardId} order by name_en`;
    const people = await sql`
      select p.id, p.name, p.phone, p.members, p.special, p.verification_status, p.sample, p.tole, a.name_ne as area_ne, a.name_en as area_en,
             exists (select 1 from devices d where d.person_id = p.id) as with_app
        from people p left join areas a on a.id = p.area_id where p.ward_id = ${wardId}
       order by case p.verification_status when 'pending' then 0 when 'verified' then 1 else 2 end, p.name limit 1000`;
    const help = await sql`select kind, status, count(*)::int as n from help_requests where ward_id = ${wardId} group by 1, 2`;
    return { ward, staff, areas, people, help };
  });

  app.post<WithId>("/wards/:id/review", LIMITS.mutation, async (req) => {
    const admin = await superAdminOf(req);
    const wardId = id.parse(req.params.id);
    const b = z.object({
      action: z.enum(["approve", "reject", "suspend"]),
      note: z.string().trim().max(500).default(""),
    }).parse(req.body);
    const nextStatus = { approve: "approved", reject: "rejected", suspend: "suspended" }[b.action];

    const updated = await sql.begin(async (tx) => {
      const [w] = await tx<{ id: string; status: string; ward_number: number | null; municipality: string; municipality_id: number | null; name_en: string }[]>`
        select id, status, ward_number, municipality, municipality_id, name_en from wards where id = ${wardId} for update`;
      if (!w) throw notFound();
      if (w.status === "open") throw new AppError(409, "WARD_NOT_JOINED");
      if (w.status === nextStatus) throw new AppError(409, "ALREADY_CHANGED");
      if (b.action === "suspend" && w.status !== "approved") throw new AppError(409, "ALREADY_CHANGED");

      // Prevent approving a second active ward with the same municipality + ward number.
      if (b.action === "approve" && w.ward_number !== null) {
        if (w.municipality_id !== null) { // rejected before, and the residents went on without an office: bring them back
          const [open] = await tx<{ id: string }[]>`select id from wards where municipality_id = ${w.municipality_id} and ward_number = ${w.ward_number} and status = 'open'`;
          if (open) { await moveResidents(tx, open.id, w.id); await tx`delete from wards where id = ${open.id}`; }
        }
        const [dup] = await tx`
          select 1 from wards
           where (municipality_id = ${w.municipality_id} or (${w.municipality_id}::int is null and municipality_id is null and lower(municipality) = lower(${w.municipality}))) and ward_number = ${w.ward_number}
             and status <> 'rejected' and id <> ${w.id}`;
        if (dup) throw new AppError(409, "WARD_NUMBER_TAKEN");
      }

      await tx`
        update wards
           set status = ${nextStatus}, review_note = ${b.note || null}, reviewed_by = ${admin.id}, reviewed_at = now()
         where id = ${wardId}`;

      if (b.action === "approve") {
        const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from contacts where ward_id = ${wardId}`;
        if (!n) {
          await tx`insert into contacts (ward_id, name_ne, name_en, phone, sort) values
            (${wardId}, 'प्रहरी', 'Police', '100', 1),
            (${wardId}, 'एम्बुलेन्स', 'Ambulance', '102', 2),
            (${wardId}, 'दमकल', 'Fire', '101', 3)`;
        }
      } else {
        // Immediately end sessions for rejected or suspended wards.
        await tx`delete from staff_sessions where staff_id in (select id from staff where ward_id = ${wardId})`;
      }

      if (b.action === "reject" && w.municipality_id !== null && w.ward_number !== null) await moveResidents(tx, wardId, await wardAt(tx, w.municipality_id, w.ward_number));

      await audit(tx, wardId, admin.id, `ward_${nextStatus}`, { ward_number: w.ward_number, name_en: w.name_en, note: b.note || undefined });
      await announce({ type: "admin_changed", what: "wards" }, tx);
      return w;
    });

    if (config.sms && await isSmsEnabled()) {
      const admins = await sql<{ phone: string }[]>`select phone from staff where ward_id = ${wardId} and role = 'admin' and phone is not null`;
      const msg = b.action === "approve"
        ? `Suniyo: Your registration for ${updated.name_en} is APPROVED. You can now sign in to the dashboard.`
        : b.action === "reject"
          ? `Suniyo: Your registration for ${updated.name_en} was rejected.${b.note ? ` Reason: ${b.note}` : ""}`
          : `Suniyo: Access for ${updated.name_en} has been suspended.${b.note ? ` Reason: ${b.note}` : ""}`;
      for (const a of admins) await sendSms(a.phone, msg.slice(0, 320)).catch(() => {});
    }

    return { ok: true, status: nextStatus };
  });

  app.delete<WithId>("/wards/:id", async (req) => {
    const admin = await superAdminOf(req);
    const wardId = id.parse(req.params.id);
    await sql.begin(async (tx) => {
      const [w] = await tx<{ status: string; name_en: string }[]>`select status, name_en from wards where id = ${wardId} for update`;
      if (!w) throw notFound();
      if (w.status !== "rejected") throw new AppError(409, "REJECT_FIRST");
      await tx`delete from wards where id = ${wardId}`;
      await audit(tx, null, admin.id, "ward_deleted", { ward_id: wardId, name_en: w.name_en });
      await announce({ type: "admin_changed", what: "wards" }, tx);
    });
    return { ok: true };
  });

  app.get("/log", async (req) => {
    await superAdminOf(req);
    return {
      log: await sql`
        select l.id, l.at, l.action, l.detail, s.name as staff, w.name_en as ward_en, w.name_ne as ward_ne, w.ward_number
          from audit_log l
          left join staff s on s.id = l.staff_id
          left join wards w on w.id = l.ward_id
         order by l.id desc limit 100`,
    };
  });
}
