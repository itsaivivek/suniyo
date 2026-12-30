import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { checkPassword, deviceOf, hashPassword, newCode, newToken, sha, useLinkCode, useSmsCode, type Device } from "../auth.ts";
import { config } from "../config.ts";
import { sql, type Sql } from "../db.ts";
import { decodeDocument, DocumentInput, normalIdNumber, saveDocuments } from "../documents.ts";
import { addressOf, AppError, notFound } from "../errors.ts";
import { addPhone, alertColumns, announce, markDelivered } from "../live.ts";
import { ITEM_WORDS, tellStaff } from "../notices.ts";
import { nearestPlace, placeNames, wardAt } from "../places.ts";
import { normalPhone } from "../phone.ts";
import { sendSms } from "../senders.ts";
import { latestVersion } from "../version.ts";

const id = z.uuid();
const phone = z.string().max(20).transform((v, ctx) => normalPhone(v) ?? (ctx.addIssue({ code: "custom", message: "phone" }), z.NEVER));
const special = z.array(z.enum(["child", "elderly", "pregnant", "disability", "illness"])).max(5);
const Profile = z.object({
  name: z.string().trim().min(2).max(80), ward_id: id, area_id: id, members: z.number().int().min(1).max(50), special, language: z.enum(["ne", "en"]),
});
// Where somebody lives: any ward of Nepal. The tole is chosen from the ward's list, or typed where there is none.
const Place = z.object({ municipality_id: z.number().int(), ward_number: z.number().int().min(1).max(99), area_id: id.nullish(), tole: z.string().trim().max(80).default("") });
const Household = z.array(z.object({ name: z.string().trim().min(1).max(80), age: z.number().int().min(0).max(120).nullable(), special })).max(30);
const Details = z.object({
  name: z.string().trim().min(2).max(80), email: z.email().max(200).transform((e) => e.toLowerCase()).nullable(),
  members: z.number().int().min(1).max(50), special, household: Household, language: z.enum(["ne", "en"]),
}).partial();
const password = z.string().min(6).max(200);
const phoneInfo = { model: z.string().max(80).optional(), app_version: z.string().max(20).optional() };
const Signup = Place.extend({
  name: z.string().trim().min(2).max(80), phone, email: z.union([z.literal(""), z.email().max(200).transform((e) => e.toLowerCase())]).default(""), password,
  language: z.enum(["ne", "en"]), code: z.string().max(6).default(""), ...phoneInfo,
});
const Kyc = z.object({ id_type: z.enum(["citizenship", "nid"]), id_number: z.string().trim().min(3).max(50), consent: z.literal(true), front: DocumentInput, back: DocumentInput.nullish() });
const Register = Profile.extend({
  phone, code: z.string().max(6).optional(), link_code: z.string().max(6).optional(),
  model: z.string().max(80).optional(), app_version: z.string().max(20).optional(),
});
const Help = z.object({
  id, kind: z.enum(["rescue", "medical", "food", "water", "shelter", "medicine"]), people_count: z.number().int().min(1).max(200),
  note: z.string().trim().max(500).default(""), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), alert_id: id.nullish(),
  // How exact the place is (metres) and how many seconds ago the phone measured it. Its clock may be wrong, so it sends an age, not a time.
  accuracy: z.number().min(0).nullish(), place_age: z.number().min(0).transform((v) => Math.min(v, 30 * 86400)).nullish(),
});
const helpColumns = sql`h.id, h.kind, h.people_count, h.note, h.status, h.handled_by, h.qty, h.not_received, h.created_at, h.updated_at,
  h.lat, h.lng, h.accuracy, h.place_at,
  h.acknowledged_at, (select name from organisations o where o.id = h.organisation_id) as organisation,
  coalesce((select json_agg(json_build_object('from_ward', m.from_ward, 'body', m.body, 'at', m.at) order by m.id) from help_messages m where m.help_id = h.id), '[]') as messages`;

// Without SMS a phone number cannot be proved. Then an app only sees what it asked for itself,
// so typing someone else's number shows nothing about them.
const own = (d: Device) => sql`h.person_id = ${d.person_id} and (${d.verified} or h.created_at >= ${d.since})`;

// The old ward checked the identity, not the new one. Its copy of the papers goes too.
async function forgetIdentity(tx: Sql, person_id: string, old_ward: string) {
  await tx`update people set verification_status = 'unverified', verified_by = null, verified_at = null, verification_note = null, id_type = null, id_number = null where id = ${person_id}`;
  await tx`delete from identity_documents where person_id = ${person_id}`;
  await announce({ type: "changed", ward_id: old_ward, what: "people" }, tx);
}
const checkArea = async (ward_id: string, area_id: string) => {
  const [area] = await sql`select 1 from areas where id = ${area_id} and ward_id = ${ward_id}`;
  if (!area) throw notFound();
};

// One phone number, one phone: signing in on a new phone signs out the old one.
async function addDevice(tx: Sql, person_id: string, since: Date | null, b: { model?: string; app_version?: string }) {
  const token = newToken();
  await tx`delete from devices where person_id = ${person_id}`;
  await tx`insert into devices (person_id, token_hash, model, app_version, since) values (${person_id}, ${sha(token)}, ${b.model ?? null}, ${b.app_version ?? null}, ${since})`;
  return token;
}
// Someone who joins during an alert must hear it too.
const joinAlerts = (tx: Sql, person_id: string, ward_id: string, area_id: string | null) => tx`
  insert into recipients (alert_id, person_id) select a.id, ${person_id} from alerts a
   where a.ward_id = ${ward_id} and a.cancelled_at is null and a.expires_at > now() and (a.area_ids is null or ${area_id}::uuid = any(a.area_ids))
  on conflict do nothing`;
const perAddress = (max: number) => ({ config: { rateLimit: { max, timeWindow: "10 minutes", keyGenerator: addressOf } } });

export async function appRoutes(app: FastifyInstance) {
  app.get("/config", async () => ({
    verify_phone: config.verifyPhone,
    firebase: config.firebase?.client ?? null,
    wards: await sql`
      select w.id, w.ward_number, w.municipality, w.name_ne, w.name_en, w.lat, w.lng,
             coalesce((select json_agg(json_build_object('id', a.id, 'name_ne', a.name_ne, 'name_en', a.name_en) order by a.name_en) from areas a where a.ward_id = w.id), '[]') as areas
        from wards w where w.status = 'approved' and exists (select 1 from areas a where a.ward_id = w.id) order by w.municipality, w.ward_number nulls last, w.name_en`,
  }));

  // The app compares this with itself and shows a notice. null: nothing to offer. The file itself is at /get/suniyo.apk.
  app.get("/version", async () => ({ latest: await latestVersion() }));

  app.post("/register/code", { config: { rateLimit: { max: 60, timeWindow: "10 minutes", keyGenerator: addressOf } } }, async (req) => {
    if (!config.verifyPhone) throw new AppError(409, "SMS_NOT_CONNECTED");
    const body = z.object({ phone }).parse(req.body);
    const code = newCode();
    const saved = await sql`
      insert into phone_codes (phone, code_hash, expires_at) values (${body.phone}, ${sha(body.phone + code)}, now() + interval '10 minutes')
      on conflict (phone) do update set code_hash = excluded.code_hash, tries = 0, expires_at = excluded.expires_at
       where phone_codes.expires_at < now() + interval '9 minutes'`;
    if (!saved.count) throw new AppError(429, "WAIT_A_MINUTE");
    await sendSms(body.phone, `Suniyo code: ${code}`);
    return { ok: true };
  });

  app.post("/register", { config: { rateLimit: { max: 200, timeWindow: "10 minutes", keyGenerator: addressOf } } }, async (req, reply) => {
    const b = Register.parse(req.body);
    const [approvedWard] = await sql`select 1 from wards where id = ${b.ward_id} and status = 'approved'`;
    if (!approvedWard) throw notFound();
    await checkArea(b.ward_id, b.area_id);
    if (config.verifyPhone) {
      const [row] = await sql<{ right: boolean }[]>`
        update phone_codes set tries = tries + 1 where phone = ${b.phone} and expires_at > now() and tries < 5
        returning code_hash = ${sha(b.phone + (b.code ?? ""))} as right`;
      if (!row?.right) throw new AppError(400, "WRONG_CODE");
      await sql`delete from phone_codes where phone = ${b.phone}`;
    }
    const token = newToken();
    const person_id = await sql.begin(async (tx) => {
      const [existing] = await tx<{ id: string; ward_id: string; verification_status: string; link_code_hash: Buffer | null; source: string }[]>`
        select id, ward_id, verification_status, link_code_hash, source from people where phone = ${b.phone} for update`;
      const [account] = existing ? await tx`select 1 from people where id = ${existing.id} and password_hash is not null` : [];
      if (account) throw new AppError(409, "PHONE_ALREADY_REGISTERED"); // has a password: sign in with it
      let matchedLink = false;
      if (existing && !config.verifyPhone && (existing.verification_status === "verified" || existing.verification_status === "pending")) {
        // Claiming an ID-verified or pending web registration without SMS requires the one-time link code.
        if (b.link_code && existing.link_code_hash && sha(b.phone + b.link_code.trim()).equals(existing.link_code_hash)) {
          matchedLink = true;
        } else {
          throw new AppError(409, "PHONE_ALREADY_REGISTERED");
        }
      }
      const verifiedByProof = config.verifyPhone || matchedLink;
      const switched = existing ? existing.ward_id !== b.ward_id : false;
      const [person] = existing
        ? await tx<{ id: string }[]>`
          update people
             set ward_id = ${b.ward_id}, area_id = ${b.area_id}, name = ${b.name}, sample = false,
                 phone_verified = ${verifiedByProof}, members = ${b.members}, special = ${b.special}, language = ${b.language}
                 ${matchedLink ? sql`, link_code_hash = null` : sql``}
                 ${switched ? sql`, verification_status = 'unverified', verified_by = null, verified_at = null, verification_note = null, id_type = null, id_number = null` : sql``}
           where id = ${existing.id}
           returning id`
        : await tx<{ id: string }[]>`
          insert into people (ward_id, area_id, name, phone, phone_verified, members, special, language, source)
          values (${b.ward_id}, ${b.area_id}, ${b.name}, ${b.phone}, ${config.verifyPhone}, ${b.members}, ${b.special}, ${b.language}, 'app')
          returning id`;
      if (switched && existing) {
        await tx`delete from identity_documents where person_id = ${existing.id}`;
        await announce({ type: "changed", ward_id: existing.ward_id, what: "people" }, tx);
      }
      await tx`delete from devices where person_id = ${person.id}`; // one phone number, one phone
      await tx`insert into devices (person_id, token_hash, model, app_version) values (${person.id}, ${sha(token)}, ${b.model ?? null}, ${b.app_version ?? null})`;
      // Someone who joins during an alert must hear it too.
      await tx`
        insert into recipients (alert_id, person_id) select a.id, ${person.id} from alerts a
         where a.ward_id = ${b.ward_id} and a.cancelled_at is null and a.expires_at > now() and (a.area_ids is null or ${b.area_id} = any(a.area_ids))
        on conflict do nothing`;
      await announce({ type: "changed", ward_id: b.ward_id, what: "people" }, tx);
      return person.id;
    });
    reply.status(201);
    return { token, person_id };
  });

  // ---------- accounts ----------
  app.post("/nearest", perAddress(60), async (req) => {
    const b = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse(req.body);
    const place = nearestPlace(b.lat, b.lng);
    if (!place) throw notFound();
    return place;
  });
  app.post("/signup", perAddress(60), async (req, reply) => {
    const b = Signup.parse(req.body);
    const [before] = await sql<{ id: string; phone: string; password_hash: string | null; verification_status: string }[]>`
      select id, phone, password_hash, verification_status from people where phone = ${b.phone}`;
    if (before?.password_hash) throw new AppError(409, "HAS_ACCOUNT");
    if (b.email && (await sql`select 1 from people where email = ${b.email} and phone <> ${b.phone}`).length) throw new AppError(409, "EMAIL_TAKEN");
    let proved = false;
    if (config.verifyPhone) {
      if (!(await useSmsCode(b.phone, b.code))) throw new AppError(400, "WRONG_CODE");
      proved = true;
    } else if (before && (before.verification_status === "verified" || before.verification_status === "pending")) {
      // The ward already knows this number. Without SMS only a code from the ward office shows whose it is.
      if (!b.code) throw new AppError(409, "PHONE_ALREADY_REGISTERED");
      if (!(await useLinkCode(before, b.code))) throw new AppError(400, "WRONG_CODE");
      proved = true;
    }
    const password_hash = await hashPassword(b.password);
    const token = await sql.begin(async (tx) => {
      const ward_id = await wardAt(tx, b.municipality_id, b.ward_number);
      if (b.area_id) await checkArea(ward_id, b.area_id);
      const values = { ward_id, area_id: b.area_id ?? null, tole: b.area_id ? "" : b.tole, name: b.name, email: b.email || null, password_hash, phone_verified: proved, language: b.language, sample: false };
      let person_id = before?.id;
      if (person_id) {
        const [old] = await tx<{ ward_id: string; password_hash: string | null }[]>`select ward_id, password_hash from people where id = ${person_id} for update`;
        if (old?.password_hash) throw new AppError(409, "HAS_ACCOUNT");
        await tx`update people set ${tx(values)}, history_since = now() where id = ${person_id}`;
        if (old && old.ward_id !== ward_id) await forgetIdentity(tx, person_id, old.ward_id);
      } else {
        const [made] = await tx<{ id: string }[]>`insert into people ${tx({ ...values, phone: b.phone, source: "app" })} on conflict (phone) do nothing returning id`;
        if (!made) throw new AppError(409, "HAS_ACCOUNT");
        person_id = made.id;
        await tx`update people set history_since = now() where id = ${person_id}`;
      }
      const token = await addDevice(tx, person_id, null, b);
      await joinAlerts(tx, person_id, ward_id, values.area_id);
      await announce({ type: "changed", ward_id, what: "people" }, tx);
      return token;
    });
    reply.status(201);
    return { token };
  });

  app.post("/login", perAddress(20), async (req) => {
    const b = z.object({ login: z.string().trim().max(200), password: z.string().max(200), ...phoneInfo }).parse(req.body);
    const number = normalPhone(b.login);
    const [p] = await sql<{ id: string; password_hash: string | null; history_since: Date | null }[]>`
      select id, password_hash, history_since from people where ${number ? sql`phone = ${number}` : sql`email = ${b.login.toLowerCase()}`}`;
    if (!(await checkPassword(b.password, p?.password_hash ?? undefined))) throw new AppError(401, "WRONG_LOGIN");
    return { token: await sql.begin((tx) => addDevice(tx, p.id, p.history_since, b)) };
  });

  // Forgotten: a code by SMS, or from the ward office when SMS is not connected.
  app.post("/password/reset", perAddress(20), async (req) => {
    const b = z.object({ phone, code: z.string().trim().length(6), password, ...phoneInfo }).parse(req.body);
    const [p] = await sql<{ id: string; phone: string; history_since: Date | null }[]>`select id, phone, history_since from people where phone = ${b.phone}`;
    if (!((config.verifyPhone && await useSmsCode(b.phone, b.code)) || (p && await useLinkCode(p, b.code))) || !p) throw new AppError(400, "WRONG_CODE");
    const password_hash = await hashPassword(b.password);
    return { token: await sql.begin(async (tx) => {
      await tx`update people set password_hash = ${password_hash}, phone_verified = true, history_since = coalesce(history_since, now()) where id = ${p.id}`;
      return addDevice(tx, p.id, p.history_since, b);
    }) };
  });
  // For somebody who joined with an older app, or who wants another one.
  app.post("/password", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req) => {
    const d = await deviceOf(req);
    const b = z.object({ old: z.string().max(200).default(""), new: password }).parse(req.body);
    const [p] = await sql<{ password_hash: string | null }[]>`select password_hash from people where id = ${d.person_id}`;
    if (p.password_hash && !(await checkPassword(b.old, p.password_hash))) throw new AppError(400, "WRONG_LOGIN");
    await sql`update people set password_hash = ${await hashPassword(b.new)}, history_since = coalesce(history_since, ${d.since}) where id = ${d.person_id}`;
    return { ok: true };
  });

  // ---------- my details ----------
  app.patch("/profile", async (req) => {
    const d = await deviceOf(req);
    const b = Details.parse(req.body);
    const given = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
    if (!Object.keys(given).length) return { ok: true };
    if (b.email && (await sql`select 1 from people where email = ${b.email} and id <> ${d.person_id}`).length) throw new AppError(409, "EMAIL_TAKEN");
    await sql`update people set ${sql({ ...given, ...(b.household ? { household: sql.json(b.household as never) } : {}) } as Record<string, never>)} where id = ${d.person_id}`;
    await announce({ type: "changed", ward_id: d.ward_id, what: "people" });
    return { ok: true };
  });
  app.put("/place", async (req) => {
    const d = await deviceOf(req);
    const b = Place.parse(req.body);
    await sql.begin(async (tx) => {
      const ward_id = await wardAt(tx, b.municipality_id, b.ward_number);
      if (b.area_id) await checkArea(ward_id, b.area_id);
      await tx`update people set ward_id = ${ward_id}, area_id = ${b.area_id ?? null}, tole = ${b.area_id ? "" : b.tole} where id = ${d.person_id}`;
      if (ward_id !== d.ward_id) { await forgetIdentity(tx, d.person_id, d.ward_id); await joinAlerts(tx, d.person_id, ward_id, b.area_id ?? null); }
      await announce({ type: "changed", ward_id, what: "people" }, tx);
    });
    return { ok: true };
  });
  app.put("/photo", { config: { rateLimit: { max: 20, timeWindow: "10 minutes" } } }, async (req) => {
    const d = await deviceOf(req);
    const { bytes } = decodeDocument({ mime: "image/jpeg", data: z.object({ data: z.string().min(16).max(700_000) }).parse(req.body).data });
    await sql`insert into person_photos (person_id, jpeg) values (${d.person_id}, ${bytes}) on conflict (person_id) do update set jpeg = excluded.jpeg, updated_at = now()`;
    await announce({ type: "changed", ward_id: d.ward_id, what: "people" });
    return { ok: true };
  });
  app.get("/photo", async (req, reply) => {
    const d = await deviceOf(req);
    const [photo] = await sql<{ jpeg: Buffer }[]>`select jpeg from person_photos where person_id = ${d.person_id}`;
    if (!photo) throw notFound();
    return reply.type("image/jpeg").send(photo.jpeg);
  });
  // KYC: citizenship or national ID. The ward office looks at it and decides.
  app.post("/kyc", { bodyLimit: 12 * 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req) => {
    const d = await deviceOf(req);
    const b = Kyc.parse(req.body);
    const front = decodeDocument(b.front), back = b.back ? decodeDocument(b.back) : null;
    await sql.begin(async (tx) => {
      const [p] = await tx<{ name: string }[]>`
        update people set id_type = ${b.id_type}, id_number = ${normalIdNumber(b.id_number)}, verification_status = 'pending',
               verification_note = null, verified_by = null, verified_at = null, consent_at = now()
         where id = ${d.person_id} and verification_status <> 'verified' returning name`;
      if (!p) throw new AppError(409, "ALREADY_CHANGED");
      if (!back) await tx`delete from identity_documents where person_id = ${d.person_id} and side = 'back'`;
      await saveDocuments(tx, d.person_id, d.ward_id, front, back);
      await tellStaff(tx, d.ward_id, { title_ne: "नयाँ परिचय जाँच बाँकी", title_en: "A new identity to check", body: p.name, link: "/people?verification=pending" });
      await announce({ type: "changed", ward_id: d.ward_id, what: "people" }, tx);
    });
    return { ok: true };
  });

  // Everything the first screen shows, in one answer.
  app.get("/home", async (req) => {
    const d = await deviceOf(req);
    const [me] = await sql`
      select p.id, p.name, p.phone, p.members, p.special, p.language, p.ward_id, p.area_id,
             p.verification_status, p.id_type, right(p.id_number, 4) as id_end, p.verified_at, p.verification_note,
             p.email, p.tole, p.household, p.password_hash is not null as has_password, p.created_at,
             (select updated_at from person_photos f where f.person_id = p.id) as photo_at,
             a.name_ne as area_ne, a.name_en as area_en
        from people p left join areas a on a.id = p.area_id where p.id = ${d.person_id}`;
    const [ward] = await sql`select id, status, municipality_id, ward_number, name_ne, name_en, phone, lat, lng, risk_level, risk, risk_at, forecast, forecast_at from wards where id = ${d.ward_id}`;
    const rivers = await sql`
      select s.id, s.name, s.value, s.warning_level, s.danger_level, s.measured_at,
             s.measured_at < now() - interval '3 hours' as old,
             (select s.value - r.value from readings r where r.station_id = s.id and r.measured_at between s.measured_at - interval '4 hours' and s.measured_at - interval '2 hours'
               order by r.measured_at desc limit 1) as change
        from ward_stations x join stations s on s.id = x.station_id
       where x.ward_id = ${d.ward_id} and s.kind = 'river' and s.value is not null order by (s.lat - ${ward.lat}) ^ 2 + (s.lng - ${ward.lng}) ^ 2`;
    const alerts = await sql`
      select ${alertColumns}, a.cancelled_at, r.seen_at, r.reply from recipients r join alerts a on a.id = r.alert_id
       where r.person_id = ${d.person_id} order by a.created_at desc limit 50`;
    const help = await sql`select ${helpColumns} from help_requests h where ${own(d)} order by h.created_at desc limit 50`;
    const shelters = await sql`select id, name_ne, name_en, lat, lng, capacity from shelters where ward_id = ${d.ward_id} order by name_en`;
    const contacts = await sql`select id, name_ne, name_en, phone from contacts where ward_id = ${d.ward_id} order by sort, name_en`;
    return { me, ward, place: placeNames(ward.municipality_id), rivers, alerts, help, shelters, contacts, now: new Date() };
  });

  app.patch("/me", async (req) => {
    const d = await deviceOf(req);
    const b = Profile.parse(req.body);
    const [approvedWard] = await sql`select 1 from wards where id = ${b.ward_id} and status = 'approved'`;
    if (!approvedWard) throw notFound();
    await checkArea(b.ward_id, b.area_id);
    const switched = b.ward_id !== d.ward_id;
    await sql.begin(async (tx) => {
      await tx`
        update people
           set name = ${b.name}, ward_id = ${b.ward_id}, area_id = ${b.area_id}, members = ${b.members},
               special = ${b.special}, language = ${b.language}
               ${switched ? sql`, verification_status = 'unverified', verified_by = null, verified_at = null, verification_note = null, id_type = null, id_number = null` : sql``}
         where id = ${d.person_id}`;
      if (switched) {
        await tx`delete from identity_documents where person_id = ${d.person_id}`;
        await announce({ type: "changed", ward_id: d.ward_id, what: "people" }, tx);
      }
      await announce({ type: "changed", ward_id: b.ward_id, what: "people" }, tx);
    });
    return { ok: true };
  });
  app.delete("/me", async (req) => { // removes the person and everything about them
    const d = await deviceOf(req);
    await sql`delete from people where id = ${d.person_id}`;
    await announce({ type: "changed", ward_id: d.ward_id, what: "people" });
    return { ok: true };
  });
  app.post("/push-token", async (req) => {
    const d = await deviceOf(req);
    const { token } = z.object({ token: z.string().min(20).max(4096) }).parse(req.body);
    await sql`update devices set push_token = ${token} where id = ${d.id}`;
    return { ok: true };
  });
  app.post("/verify-link", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req) => {
    const d = await deviceOf(req);
    const token = newToken();
    const [{ expires_at }] = await sql<{ expires_at: Date }[]>`
      insert into verify_links (token_hash, person_id, expires_at)
      values (${sha(token)}, ${d.person_id}, now() + interval '15 minutes')
      returning expires_at`;
    return { url: `${config.publicUrl}/verify-id?token=${encodeURIComponent(token)}`, expires_at };
  });

  app.post<{ Params: { id: string } }>("/alerts/:id/got", async (req) => {
    const d = await deviceOf(req);
    await markDelivered(id.parse(req.params.id), d.person_id);
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>("/alerts/:id/seen", async (req) => {
    const d = await deviceOf(req);
    await sql`update recipients set seen_at = coalesce(seen_at, now()), delivered_at = coalesce(delivered_at, now()) where alert_id = ${id.parse(req.params.id)} and person_id = ${d.person_id}`;
    await announce({ type: "changed", ward_id: d.ward_id, what: "alerts" });
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>("/alerts/:id/reply", async (req) => {
    const d = await deviceOf(req);
    const { reply } = z.object({ reply: z.enum(["safe", "need_help"]) }).parse(req.body);
    const done = await sql`
      update recipients set reply = ${reply}, reply_at = now(), seen_at = coalesce(seen_at, now()), delivered_at = coalesce(delivered_at, now())
       where alert_id = ${id.parse(req.params.id)} and person_id = ${d.person_id}`;
    if (!done.count) throw notFound();
    await announce({ type: "changed", ward_id: d.ward_id, what: "alerts" });
    return { ok: true };
  });
  app.get<{ Params: { id: string } }>("/alerts/:id/voice", async (req, reply) => {
    const d = await deviceOf(req);
    const [voice] = await sql<{ wav: Buffer }[]>`
      select v.wav from recipients r join alerts a on a.id = r.alert_id join voices v on v.id = a.voice_id
       where r.alert_id = ${id.parse(req.params.id)} and r.person_id = ${d.person_id}`;
    if (!voice) throw notFound();
    return reply.type("audio/wav").send(voice.wav);
  });

  app.post("/help", { config: { rateLimit: { max: 30, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const d = await deviceOf(req);
    const b = Help.parse(req.body);
    const [ward] = await sql<{ status: string }[]>`select status from wards where id = ${d.ward_id}`;
    if (ward.status !== "approved") throw new AppError(409, "WARD_NOT_JOINED"); // nobody would read it
    await sql.begin(async (tx) => {
      const [again] = await tx`select 1 from help_requests where id = ${b.id}`;
      await tx`
        insert into help_requests (id, ward_id, person_id, alert_id, kind, people_count, note, lat, lng, accuracy, place_at)
        values (${b.id}, ${d.ward_id}, ${d.person_id}, ${b.alert_id ?? null}, ${b.kind}, ${b.people_count}, ${b.note}, ${b.lat ?? null}, ${b.lng ?? null}, ${b.accuracy ?? null},
                now() - ${b.place_age ?? null}::float8 * interval '1 second')
        -- The phone sends again when it is not sure, and when it finds its place after asking. Only a newer place changes anything.
        on conflict (id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, place_at = excluded.place_at
         where help_requests.person_id = excluded.person_id and help_requests.status in ('new','on_the_way')
           and (${d.verified} or help_requests.created_at >= ${d.since})
           and excluded.lat is not null and excluded.lng is not null and excluded.place_at > coalesce(help_requests.place_at, '-infinity')`;
      if (!again) {
        const [p] = await tx<{ name: string }[]>`select name from people where id = ${d.person_id}`;
        const [ne, en] = ITEM_WORDS[b.kind];
        await tellStaff(tx, d.ward_id, { level: b.kind === "rescue" || b.kind === "medical" ? "danger" : "warning", title_ne: `मद्दत चाहियो: ${ne}`, title_en: `Help needed: ${en}`, body: `${p.name}, ${b.people_count}`, link: "/help" });
      }
      await announce({ type: "changed", ward_id: d.ward_id, what: "help" }, tx);
    });
    reply.status(201);
    return { ok: true };
  });
  // Only the family can say that it arrived. "No" puts the request back at the start.
  app.post<{ Params: { id: string } }>("/help/:id/received", async (req) => {
    const d = await deviceOf(req);
    const { received } = z.object({ received: z.boolean() }).parse(req.body);
    const done = received
      ? await sql`update help_requests h set status = 'received', updated_at = now() where h.id = ${id.parse(req.params.id)} and ${own(d)} and h.status in ('on_the_way','delivered')`
      : await sql`update help_requests h set status = 'new', not_received = not_received + 1, updated_at = now() where h.id = ${id.parse(req.params.id)} and ${own(d)} and h.status = 'delivered'`;
    if (!done.count) throw new AppError(409, "ALREADY_CHANGED");
    await announce({ type: "changed", ward_id: d.ward_id, what: "help" });
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>("/help/:id/cancel", async (req) => {
    const d = await deviceOf(req);
    const done = await sql`update help_requests h set status = 'cancelled', updated_at = now() where h.id = ${id.parse(req.params.id)} and ${own(d)} and h.status = 'new'`;
    if (!done.count) throw new AppError(409, "ALREADY_CHANGED");
    await announce({ type: "changed", ward_id: d.ward_id, what: "help" });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/help/:id/messages", { config: { rateLimit: { max: 30, timeWindow: "10 minutes" } } }, async (req, reply) => {
    const d = await deviceOf(req);
    const { body } = z.object({ body: z.string().trim().min(1).max(500) }).parse(req.body);
    const done = await sql`insert into help_messages (help_id, from_ward, body) select h.id, false, ${body} from help_requests h where h.id = ${id.parse(req.params.id)} and ${own(d)}`;
    if (!done.count) throw notFound();
    const [p] = await sql<{ name: string }[]>`select name from people where id = ${d.person_id}`;
    await tellStaff(sql, d.ward_id, { title_ne: `${p.name} को सन्देश`, title_en: `Message from ${p.name}`, body, link: "/help" });
    await announce({ type: "changed", ward_id: d.ward_id, what: "help" });
    reply.status(201);
    return { ok: true };
  });

  app.get("/live", {
    websocket: true,
    preValidation: async (req) => { (req as unknown as { device: Device }).device = await deviceOf(req); },
  }, (ws, req) => { void addPhone(ws, (req as unknown as { device: Device }).device).catch((e) => { console.error("live:", e.message); ws.close(1011); }); });
}
