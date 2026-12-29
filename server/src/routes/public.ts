import type { FastifyInstance } from "fastify";
import { createReadStream, statSync } from "node:fs";
import { z } from "zod";
import { config } from "../config.ts";
import { sql } from "../db.ts";
import { notFound } from "../errors.ts";
import { announce } from "../live.ts";
import { fromTwilio } from "../senders.ts";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const twiml = (inside: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inside}</Response>`;

export async function publicRoutes(app: FastifyInstance) {
  app.get("/health", async () => { await sql`select 1`; return { ok: true }; });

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
