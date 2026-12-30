import type { FastifyInstance } from "fastify";
import { createReadStream, statSync } from "node:fs";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { newCode, sha } from "../auth.ts";
import { config } from "../config.ts";
import { sql } from "../db.ts";
import { decodeDocument, DocumentInput, normalIdNumber, saveDocuments } from "../documents.ts";
import { addressOf, AppError, notFound } from "../errors.ts";
import { announce } from "../live.ts";
import { normalPhone } from "../phone.ts";
import { connected, fromTwilio, sendSms } from "../senders.ts";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const twiml = (inside: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inside}</Response>`;
const id = z.uuid();
const mobile = z.string().max(20).transform((v, ctx) => normalPhone(v) ?? (ctx.addIssue({ code: "custom", message: "phone" }), z.NEVER));
const special = z.array(z.enum(["child", "elderly", "pregnant", "disability", "illness"])).max(5).default([]);
const newLinkCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

const PublicRegister = z.object({
  name: z.string().trim().min(2).max(80),
  phone: mobile,
  code: z.string().max(6).optional(),
  ward_id: id,
  area_id: id.nullable().default(null),
  members: z.number().int().min(1).max(50).default(1),
  special,
  language: z.enum(["ne", "en"]).default("ne"),
  address_note: z.string().trim().max(200).default(""),
  id_type: z.enum(["citizenship", "nid"]),
  id_number: z.string().trim().min(3).max(50),
  consent: z.literal(true),
  front: DocumentInput,
  back: DocumentInput.nullable().optional(),
});
const VerifyByToken = z.object({
  id_type: z.enum(["citizenship", "nid"]),
  id_number: z.string().trim().min(3).max(50),
  address_note: z.string().trim().max(200).default(""),
  consent: z.literal(true),
  front: DocumentInput,
  back: DocumentInput.nullable().optional(),
});

export async function publicRoutes(app: FastifyInstance) {
  app.get("/health", async () => { await sql`select 1`; return { ok: true }; });

  // ---------- public resident registration (web) with citizenship / NID upload ----------
  app.get("/api/public/config", async () => ({
    municipality: config.municipality,
    verify_phone: connected.sms,
    app_ready: !!(config.apkUrl || config.apkPath),
    app_url: `${config.publicUrl}/get`,
    wards: await sql`
      select w.id, w.ward_number, w.municipality, w.name_ne, w.name_en, w.lat, w.lng,
             coalesce((select json_agg(json_build_object('id', a.id, 'name_ne', a.name_ne, 'name_en', a.name_en) order by a.name_en) from areas a where a.ward_id = w.id), '[]') as areas
        from wards w
       where w.status = 'approved'
       order by w.municipality, w.ward_number nulls last, w.name_en`,
  }));

  app.post("/api/public/register/code", { config: { rateLimit: { max: 30, timeWindow: "10 minutes", keyGenerator: addressOf } } }, async (req) => {
    if (!connected.sms) throw new AppError(409, "SMS_NOT_CONNECTED");
    const body = z.object({ phone: mobile }).parse(req.body);
    const code = newCode();
    const saved = await sql`
      insert into phone_codes (phone, code_hash, expires_at) values (${body.phone}, ${sha(body.phone + code)}, now() + interval '10 minutes')
      on conflict (phone) do update set code_hash = excluded.code_hash, tries = 0, expires_at = excluded.expires_at
       where phone_codes.expires_at < now() + interval '9 minutes'`;
    if (!saved.count) throw new AppError(429, "WAIT_A_MINUTE");
    await sendSms(body.phone, `Suniyo code: ${code}`);
    return { ok: true };
  });

  app.post("/api/public/register", { bodyLimit: 12 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: "30 minutes", keyGenerator: addressOf } } }, async (req, reply) => {
    const b = PublicRegister.parse(req.body);
    const front = decodeDocument(b.front);
    const back = b.back ? decodeDocument(b.back) : null;
    const [ward] = await sql<{ id: string; name_ne: string; name_en: string; ward_number: number | null }[]>`
      select id, name_ne, name_en, ward_number from wards where id = ${b.ward_id} and status = 'approved'`;
    if (!ward) throw notFound();
    if (b.area_id) {
      const [area] = await sql`select 1 from areas where id = ${b.area_id} and ward_id = ${b.ward_id}`;
      if (!area) throw notFound();
    }
    if (connected.sms) {
      const [row] = await sql<{ right: boolean }[]>`
        update phone_codes set tries = tries + 1 where phone = ${b.phone} and expires_at > now() and tries < 5
        returning code_hash = ${sha(b.phone + (b.code ?? ""))} as right`;
      if (!row?.right) throw new AppError(400, "WRONG_CODE");
      await sql`delete from phone_codes where phone = ${b.phone}`;
    }

    const linkCode = !connected.sms ? newLinkCode() : null;
    const idNumber = normalIdNumber(b.id_number);
    const person_id = await sql.begin(async (tx) => {
      const [existing] = await tx<{ id: string; ward_id: string }[]>`select id, ward_id from people where phone = ${b.phone} for update`;
      if (existing && !connected.sms) {
        // Without SMS OTP we cannot verify ownership, so never overwrite or leak an existing resident's record.
        throw new AppError(409, "PHONE_ALREADY_REGISTERED");
      }
      let pid: string;
      if (existing) {
        pid = existing.id;
        await tx`
          update people
             set ward_id = ${b.ward_id}, area_id = ${b.area_id}, name = ${b.name}, phone_verified = true,
                 members = ${b.members}, special = ${b.special}, language = ${b.language}, sample = false,
                 address_note = ${b.address_note}, id_type = ${b.id_type}, id_number = ${idNumber},
                 verification_status = 'pending', verification_note = null, verified_by = null, verified_at = null,
                 consent_at = now(), source = 'web', link_code_hash = null
           where id = ${pid}`;
        if (existing.ward_id !== b.ward_id) await announce({ type: "changed", ward_id: existing.ward_id, what: "people" }, tx);
      } else {
        const [created] = await tx<{ id: string }[]>`
          insert into people (
            ward_id, area_id, name, phone, phone_verified, members, special, language,
            address_note, id_type, id_number, verification_status, consent_at, source, link_code_hash
          ) values (
            ${b.ward_id}, ${b.area_id}, ${b.name}, ${b.phone}, ${connected.sms}, ${b.members}, ${b.special}, ${b.language},
            ${b.address_note}, ${b.id_type}, ${idNumber}, 'pending', now(), 'web', ${linkCode ? sha(b.phone + linkCode) : null}
          ) returning id`;
        pid = created.id;
      }
      if (!back) await tx`delete from identity_documents where person_id = ${pid} and side = 'back'`;
      await saveDocuments(tx, pid, b.ward_id, front, back);
      await tx`
        insert into recipients (alert_id, person_id)
        select a.id, ${pid} from alerts a
         where a.ward_id = ${b.ward_id} and a.cancelled_at is null and a.expires_at > now()
           and (a.area_ids is null or ${b.area_id}::uuid is null or ${b.area_id} = any(a.area_ids))
        on conflict do nothing`;
      await announce({ type: "changed", ward_id: b.ward_id, what: "people" }, tx);
      return pid;
    });

    reply.status(201);
    return {
      ok: true,
      person_id,
      verification_status: "pending",
      ward,
      link_code: linkCode,
      app_url: `${config.publicUrl}/get`,
    };
  });

  // Short-lived mobile app link for uploading Citizenship/NID using the phone's browser & camera.
  app.get<{ Params: { token: string } }>("/api/public/verify-id/:token", async (req) => {
    const token = req.params.token;
    if (!token || token.length < 20 || token.length > 200) throw notFound();
    const [row] = await sql`
      select p.name, p.phone, p.address_note, p.id_type, p.verification_status, p.verification_note,
             w.ward_number, w.name_ne as ward_ne, w.name_en as ward_en,
             a.name_ne as area_ne, a.name_en as area_en
        from verify_links v
        join people p on p.id = v.person_id
        join wards w on w.id = p.ward_id
        left join areas a on a.id = p.area_id
       where v.token_hash = ${sha(token)} and v.expires_at > now() and w.status = 'approved'`;
    if (!row) throw new AppError(404, "LINK_EXPIRED");
    return row;
  });

  app.post<{ Params: { token: string } }>("/api/public/verify-id/:token", { bodyLimit: 12 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: "10 minutes", keyGenerator: addressOf } } }, async (req) => {
    const token = req.params.token;
    if (!token || token.length < 20 || token.length > 200) throw notFound();
    const b = VerifyByToken.parse(req.body);
    const front = decodeDocument(b.front);
    const back = b.back ? decodeDocument(b.back) : null;
    const idNumber = normalIdNumber(b.id_number);

    await sql.begin(async (tx) => {
      const [link] = await tx<{ person_id: string; ward_id: string }[]>`
        select v.person_id, p.ward_id
          from verify_links v
          join people p on p.id = v.person_id
          join wards w on w.id = p.ward_id
         where v.token_hash = ${sha(token)} and v.expires_at > now() and w.status = 'approved'
         for update of v`;
      if (!link) throw new AppError(404, "LINK_EXPIRED");
      await tx`
        update people
           set id_type = ${b.id_type}, id_number = ${idNumber}, address_note = ${b.address_note},
               verification_status = 'pending', verification_note = null, verified_by = null, verified_at = null,
               consent_at = now()
         where id = ${link.person_id}`;
      if (!back) await tx`delete from identity_documents where person_id = ${link.person_id} and side = 'back'`;
      await saveDocuments(tx, link.person_id, link.ward_id, front, back);
      await tx`delete from verify_links where token_hash = ${sha(token)}`;
      await announce({ type: "changed", ward_id: link.ward_id, what: "people" }, tx);
      await announce({ type: "person", person_id: link.person_id }, tx);
    });
    return { ok: true, verification_status: "pending" };
  });

  app.get("/get/suniyo.apk", async (_req, reply) => {
    if (config.apkUrl) return reply.redirect(config.apkUrl);
    if (!config.apkPath) throw notFound();
    return reply.type("application/vnd.android.package-archive").header("Content-Disposition", 'attachment; filename="suniyo.apk"')
      .header("Content-Length", statSync(config.apkPath).size).send(createReadStream(config.apkPath));
  });
  // Scanned from the dashboard: download the app, then connect it to this server.
  app.get("/get", async (_req, reply) => reply.type("text/html; charset=utf-8").send(downloadPage()));

  // ---------- a phone call asks what to say. Keys: 1 safe, 2 need help, 9 repeat ----------
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));
  app.post<{ Params: { id: string } }>("/hooks/call/:id", async (req, reply) => {
    const form = (req.body ?? {}) as Record<string, string>;
    if (!fromTwilio(req.url, form, req.headers["x-twilio-signature"] as string)) return reply.status(403).send();
    const [m] = await sql<{ alert_id: string; person_id: string; ward_id: string; voice_id: string | null; practice: boolean; title_en: string; body_en: string }[]>`
      select m.alert_id, m.person_id, a.ward_id, a.voice_id, a.practice, a.title_en, a.body_en from messages m join alerts a on a.id = m.alert_id where m.id = ${z.uuid().parse(req.params.id)}`;
    if (!m) throw notFound();
    reply.type("text/xml");
    const answer = { "1": "safe", "2": "need_help" }[form.Digits];
    if (answer) {
      await sql`update recipients set reply = ${answer}, reply_at = now(), seen_at = coalesce(seen_at, now()) where alert_id = ${m.alert_id} and person_id = ${m.person_id}`;
      await sql`update messages set status = 'answered', updated_at = now() where id = ${req.params.id}`;
      await announce({ type: "changed", ward_id: m.ward_id, what: "alerts" });
      return twiml('<Say language="en-IN">Thank you. The ward has your answer.</Say><Hangup/>');
    }
    const message = m.voice_id
      ? `${m.practice ? '<Say language="en-IN">This is a drill.</Say>' : ""}<Play>${config.publicUrl}/hooks/voice/${m.voice_id}</Play>`
      : `<Say language="en-IN">${m.practice ? "This is a drill. " : ""}${xml(`${m.title_en}. ${m.body_en}`)}</Say>`;
    return twiml(`<Gather numDigits="1" timeout="12" action="${config.publicUrl}/hooks/call/${req.params.id}">${message}<Say language="en-IN">Press 1 if you are safe. Press 2 if you need help.</Say></Gather>`);
  });
  app.post<{ Params: { id: string } }>("/hooks/call/:id/status", async (req, reply) => {
    const form = (req.body ?? {}) as Record<string, string>;
    if (!fromTwilio(req.url, form, req.headers["x-twilio-signature"] as string)) return reply.status(403).send();
    // "answered" was already written if the family pressed a key. Anything else means we have no answer.
    const [m] = await sql<{ ward_id: string }[]>`
      update messages m set status = 'no_answer', updated_at = now() from alerts a where a.id = m.alert_id and m.id = ${z.uuid().parse(req.params.id)} and m.status in ('sending','sent') returning a.ward_id`;
    if (m) await announce({ type: "changed", ward_id: m.ward_id, what: "alerts" });
    return reply.status(204).send();
  });
  // The recording itself. The id cannot be guessed, and it holds only what the ward told everyone.
  app.get<{ Params: { id: string } }>("/hooks/voice/:id", async (req, reply) => {
    const [voice] = await sql<{ wav: Buffer }[]>`select wav from voices where id = ${z.uuid().parse(req.params.id)}`;
    if (!voice) throw notFound();
    return reply.type("audio/wav").send(voice.wav);
  });

  // ---------- outreach campaign phone calls ----------
  app.post<{ Params: { id: string } }>("/hooks/campaign-call/:id", async (req, reply) => {
    const form = (req.body ?? {}) as Record<string, string>;
    if (!fromTwilio(req.url, form, req.headers["x-twilio-signature"] as string)) return reply.status(403).send();
    const [m] = await sql<{ campaign_id: string; ward_id: string; voice_id: string | null; message_en: string; message_ne: string }[]>`
      select m.campaign_id, c.ward_id, c.voice_id, c.message_en, c.message_ne
        from campaign_messages m join campaigns c on c.id = m.campaign_id
       where m.id = ${z.uuid().parse(req.params.id)}`;
    if (!m) throw notFound();
    await sql`update campaign_messages set status = 'answered', updated_at = now() where id = ${req.params.id}`;
    await announce({ type: "changed", ward_id: m.ward_id, what: "campaigns" });
    reply.type("text/xml");
    const content = m.voice_id
      ? `<Play>${config.publicUrl}/hooks/voice/${m.voice_id}</Play>`
      : `<Say language="en-IN">${xml(m.message_en || "Please install the Suniyo flood alert app from your ward office.")}</Say>`;
    return twiml(`${content}<Hangup/>`);
  });
  app.post<{ Params: { id: string } }>("/hooks/campaign-call/:id/status", async (req, reply) => {
    const form = (req.body ?? {}) as Record<string, string>;
    if (!fromTwilio(req.url, form, req.headers["x-twilio-signature"] as string)) return reply.status(403).send();
    const [m] = await sql<{ ward_id: string }[]>`
      update campaign_messages m set status = 'no_answer', updated_at = now() from campaigns c
       where c.id = m.campaign_id and m.id = ${z.uuid().parse(req.params.id)} and m.status in ('sending','sent') returning c.ward_id`;
    if (m) await announce({ type: "changed", ward_id: m.ward_id, what: "campaigns" });
    return reply.status(204).send();
  });
}

const downloadPage = () => `<!doctype html><html lang="ne"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Suniyo app</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 -apple-system,"Segoe UI",Roboto,"Noto Sans Devanagari",sans-serif;color:#10222e;background:radial-gradient(90% 60% at 10% 0,#bfe3f5,transparent),radial-gradient(80% 60% at 100% 20%,#d5e8d8,transparent),#eaf2f6}
main{width:min(26rem,calc(100vw - 2rem));box-sizing:border-box;padding:1.75rem;border-radius:28px;background:rgb(255 255 255/.72);backdrop-filter:blur(24px) saturate(1.6);border:1px solid rgb(255 255 255/.8);box-shadow:0 20px 50px rgb(16 60 90/.14)}
h1{margin:0;font-size:1.9rem;line-height:1.3}p{margin:.25rem 0 1rem}a{display:block;margin-top:.75rem;padding:.9rem 1rem;border-radius:16px;text-align:center;font-weight:600;text-decoration:none}
.go{background:#0a6cba;color:#fff}.link{background:#fff;color:#0a5a9c;border:1px solid #c9dbe7}ol{padding-left:1.25rem;margin:1.25rem 0 0}small{display:block;font-weight:400;opacity:.85}</style></head><body><main>
<h1>सुनियो</h1><p>वडाको बाढी सूचना र मद्दत एप</p>
${config.apkUrl || config.apkPath ? `<a class="go" href="${xml(config.apkUrl ?? "/get/suniyo.apk")}">1. एप डाउनलोड गर्नुहोस्<small>Download the app</small></a>` : "<p><b>एप अझै तयार छैन। The app is not ready yet.</b></p>"}
<a class="link" href="suniyo://connect?server=${encodeURIComponent(config.publicUrl)}">2. इन्स्टल भएपछि यहाँ थिचेर खोल्नुहोस्<small>After installing, open the app from here</small></a>
<ol><li>डाउनलोड भएको फाइल खोल्नुहोस्।</li><li>“यो स्रोतबाट इन्स्टल गर्न दिनुहोस्” सोधे अनुमति दिनुहोस्।</li><li>इन्स्टल थिच्नुहोस्, अनि माथिको नम्बर 2 थिच्नुहोस्।</li></ol></main></body></html>`;
