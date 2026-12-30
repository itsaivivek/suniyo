import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

// Fake textbee gateway so we can verify zero SMS requests ever leave when smsEnabled is false.
const forwardedSms: { recipients: string[]; message: string }[] = [];
const fake = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c)).on("end", () => {
    const say = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.headers["x-api-key"] !== "phase0-key") return say(401, {});
    if (req.url === "/api/v1/gateway/devices") {
      return say(200, { data: [{ _id: "dev1", enabled: true, isDefault: true, brand: "Test", model: "Phone", lastHeartbeat: new Date().toISOString(), deliveryMode: "push", batteryInfo: { percentage: 85 } }] });
    }
    if (req.url === "/api/v1/billing/usage") {
      return say(200, { messages: { today: { remaining: 40 }, period: { remaining: 250 } } });
    }
    if (req.url === "/api/v1/gateway/send-sms") {
      const body = JSON.parse(raw) as { recipients: string[]; message: string };
      forwardedSms.push(body);
      return say(200, { data: { success: true, smsBatchId: `batch-${forwardedSms.length}`, recipientCount: body.recipients.length } });
    }
    if (req.url?.startsWith("/api/v1/gateway/devices/dev1/sms-batch/")) {
      return say(200, { data: { messages: [{ status: "sent" }] } });
    }
    return say(404, {});
  });
});
await new Promise<void>((ok) => fake.listen(0, "127.0.0.1", ok));
Object.assign(process.env, {
  TEXTBEE_API_KEY: "phase0-key",
  TEXTBEE_URL: `http://127.0.0.1:${(fake.address() as { port: number }).port}`,
});

const { buildApp } = await import("../src/app.ts");
const { migrate, sql } = await import("../src/db.ts");
const { startLive, stopLive } = await import("../src/live.ts");
const { startJobs, stopJobs } = await import("../src/jobs.ts");
const { firstStart } = await import("../src/sample.ts");
const { hashPassword } = await import("../src/auth.ts");
const { sendSms } = await import("../src/senders.ts");
const { messageJob } = await import("../src/alerts.ts");
const { campaignMessageJob } = await import("../src/campaigns.ts");

let app: Awaited<ReturnType<typeof buildApp>>, base = "";
let wardCookie = "", officerCookie = "", ward2Cookie = "", superCookie = "";
let ward_id = "", person_id = "";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function call(method: string, path: string, cookie: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const login = async (email: string, password: string) => {
  const r = await fetch(`${base}/api/ward/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
};

before(async () => {
  await migrate();
  await firstStart();
  await startJobs();
  app = await buildApp();
  await startLive();
  base = await app.listen({ port: 0, host: "127.0.0.1" });

  superCookie = await login("super@test.np", "super-password-1");
  wardCookie = await login("a@test.np", "test-password-1");
  const me = (await call("GET", "/api/ward/me", wardCookie)).body;
  ward_id = me.ward.id;

  // Create a ward officer (non-admin) and a second ward for isolation tests.
  await sql`insert into staff (ward_id, name, email, password_hash, role) values (${ward_id}, 'Officer One', 'officer@test.np', ${await hashPassword("officer-pass-1")}, 'officer')`;
  officerCookie = await login("officer@test.np", "officer-pass-1");

  const [w2] = await sql<{ id: string }[]>`insert into wards (name_ne, name_en, municipality, lat, lng, status) values ('वडा २', 'Ward 2', 'Other Muni', 28.55, 81.15, 'approved') returning id`;
  await sql`insert into staff (ward_id, name, email, password_hash, role) values (${w2.id}, 'Ward 2 Admin', 'w2@test.np', ${await hashPassword("ward2-pass-12")}, 'admin')`;
  ward2Cookie = await login("w2@test.np", "ward2-pass-12");

  // Add a real (non-sample) resident without app so SMS tests target them.
  await call("POST", "/api/ward/people", wardCookie, { people: [{ name: "Real Resident", phone: "9800000123", area_id: null }] });
  const [p] = await sql<{ id: string }[]>`select id from people where phone = '+9779800000123'`;
  person_id = p.id;
});

after(async () => {
  await stopLive();
  await app.close();
  await stopJobs();
  await sql.end();
  fake.close();
});

test("ward collections section shows municipality dispatches accurately, enforces isolation, and syncs acknowledgments", async () => {
  assert.equal((await call("POST", "/api/admin/partners", superCookie, { name: "District Red Cross", kind: "red_cross" })).status, 201);
  const partner = (await call("GET", "/api/admin/supplies", superCookie)).body.partners[0];
  assert.equal((await call("POST", "/api/admin/supplies", superCookie, { direction: "in", item: "food", qty: 100, partner_id: partner.id, ward_id: null, note: "Rice sacks" })).status, 201);
  assert.equal((await call("POST", "/api/admin/supplies", superCookie, { direction: "in", item: "blanket", qty: 50, partner_id: partner.id, ward_id: null, note: "Winter blankets" })).status, 201);

  // Ward asks for food; Municipality dispatches food from store + sends blankets directly.
  assert.equal((await call("POST", "/api/ward/services", wardCookie, { kind: "food", qty: 25, urgent: true, note: "Need food packs" })).status, 201);
  const reqId = (await call("GET", "/api/admin/services", superCookie)).body.requests[0].id;
  assert.equal((await call("POST", `/api/admin/services/${reqId}`, superCookie, { status: "sent", from_store: 25, answer: "Sent via tractor" })).status, 200);
  assert.equal((await call("POST", "/api/admin/supplies", superCookie, { direction: "out", item: "blanket", qty: 15, partner_id: null, ward_id, note: "Direct relief blankets" })).status, 201);

  // Ward 1 sees both items accurately with sender municipality and stock flags.
  const w1Col = (await call("GET", "/api/ward/collections", wardCookie)).body;
  assert.equal(w1Col.collections.length, 2);
  const food = w1Col.collections.find((c: any) => c.item === "food");
  const blanket = w1Col.collections.find((c: any) => c.item === "blanket");
  assert.equal(food.qty, 25);
  assert.equal(food.in_ward_stock, true);
  assert.equal(food.received_at, null);
  assert.equal(food.sender_municipality, "Test Municipality");
  assert.equal(food.service_request_id, reqId);
  assert.equal(blanket.qty, 15);
  assert.equal(blanket.in_ward_stock, false);

  // Overview exposes pending collections count for the sidebar badge.
  const ov = (await call("GET", "/api/ward/overview", wardCookie)).body;
  assert.deepEqual(ov.collections, { total: 2, pending: 2 });

  // Ward 2 cannot view or confirm Ward 1's collections.
  const w2Col = (await call("GET", "/api/ward/collections", ward2Cookie)).body;
  assert.equal(w2Col.collections.length, 0);
  assert.equal((await call("POST", `/api/ward/collections/${food.id}/receive`, ward2Cookie)).status, 409);

  // Ward 1 confirms food collection -> linked service request becomes "done", municipality ledger sees received_at.
  assert.equal((await call("POST", `/api/ward/collections/${food.id}/receive`, wardCookie)).status, 200);
  const afterReq = (await call("GET", "/api/ward/services", wardCookie)).body.requests[0];
  assert.equal(afterReq.status, "done");
  const adminMoves = (await call("GET", "/api/admin/supplies", superCookie)).body.moves;
  assert.ok(adminMoves.find((m: any) => m.id === food.id).received_at);
  assert.equal(adminMoves.find((m: any) => m.id === blanket.id).received_at, null);

  // Confirming blanket via collections endpoint clears pending badge to 0.
  assert.equal((await call("POST", `/api/ward/collections/${blanket.id}/receive`, wardCookie)).status, 200);
  assert.deepEqual((await call("GET", "/api/ward/overview", wardCookie)).body.collections, { total: 2, pending: 0 });
});

test("SMS forwarding kill-switch: 1-click OFF blocks every route, YES required to turn ON", async () => {
  // Initially ON
  const initial = (await call("GET", "/api/ward/sms-settings", wardCookie)).body;
  assert.equal(initial.smsEnabled, true);
  assert.equal(initial.configured, true);
  assert.equal(initial.active, true);

  // Officer cannot toggle the kill-switch.
  assert.equal((await call("PUT", "/api/ward/sms-settings", officerCookie, { enabled: false })).status, 403);

  // Admin turns SMS OFF with one click (no confirm string required).
  const offRes = await call("PUT", "/api/ward/sms-settings", wardCookie, { enabled: false });
  assert.equal(offRes.status, 200);
  assert.equal(offRes.body.smsEnabled, false);
  assert.equal(offRes.body.active, false);
  assert.equal((await call("GET", "/api/ward/me", wardCookie)).body.connected.sms, false);

  // Every SMS-triggering path strictly refuses to forward while OFF.
  assert.equal((await call("POST", "/api/ward/test-sms", wardCookie, { phone: "9800000123" })).body.code, "SMS_DISABLED");
  assert.equal((await call("POST", `/api/ward/people/${person_id}/sms`, wardCookie, { text: "Hello test" })).body.code, "SMS_DISABLED");
  assert.equal(await sendSms("+9779800000123", "Direct sender test"), null);

  const alertRes = await call("POST", "/api/ward/alerts", wardCookie, {
    level: "warning", practice: true, title_ne: "परीक्षण", title_en: "Test",
    body_ne: "परीक्षण सन्देश", body_en: "Test body", area_ids: null, voice_id: null,
    sms: "everyone", call: "none", escalate_minutes: null, hours: 2,
  });
  assert.equal(alertRes.status, 201);
  await messageJob("sms", { alert_id: alertRes.body.id });
  const alertMsg = (await sql<{ status: string; error: string }[]>`select status, error from messages where alert_id = ${alertRes.body.id} and person_id = ${person_id}`)[0];
  assert.deepEqual([alertMsg.status, alertMsg.error], ["not_connected", "SMS_DISABLED"]);

  const campRes = await call("POST", "/api/ward/campaigns", wardCookie, {
    title: "Test campaign", message_ne: "कृपया एप राख्नुहोस्", message_en: "Install app",
    audience: "without_app", area_ids: null, voice_id: null, sms: true, call: false,
  });
  assert.equal(campRes.status, 201);
  await campaignMessageJob("sms", { campaign_id: campRes.body.id });
  const campMsg = (await sql<{ status: string; error: string }[]>`select status, error from campaign_messages where campaign_id = ${campRes.body.id} and person_id = ${person_id}`)[0];
  assert.deepEqual([campMsg.status, campMsg.error], ["not_connected", "SMS_DISABLED"]);

  // Zero SMS calls reached the fake textbee server!
  assert.equal(forwardedSms.length, 0);

  // Turning ON without typing YES is rejected.
  assert.equal((await call("PUT", "/api/ward/sms-settings", superCookie, { enabled: true })).body.code, "SMS_CONFIRM_REQUIRED");
  assert.equal((await call("PUT", "/api/ward/sms-settings", superCookie, { enabled: true, confirm: "no" })).body.code, "SMS_CONFIRM_REQUIRED");
  assert.equal((await call("PUT", "/api/ward/sms-settings", superCookie, { enabled: true, confirm: "YEP" })).body.code, "SMS_CONFIRM_REQUIRED");

  // Typing YES (case-insensitive) re-enables SMS forwarding and persists in DB.
  const onRes = await call("PUT", "/api/ward/sms-settings", superCookie, { enabled: true, confirm: "  yes  " });
  assert.equal(onRes.status, 200);
  assert.equal(onRes.body.smsEnabled, true);
  assert.equal((await call("GET", "/api/ward/me", wardCookie)).body.connected.sms, true);

  // Now sending a test SMS succeeds and reaches fake textbee!
  const sentTest = await call("POST", "/api/ward/test-sms", wardCookie, { phone: "9800000123" });
  assert.equal(sentTest.status, 200);
  assert.equal(sentTest.body.result, "sent");
  assert.equal(forwardedSms.length, 1);
  await call("POST", `/api/ward/alerts/${alertRes.body.id}/cancel`, wardCookie);
});
