import "./setup.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

// A pretend textbee. No real SMS is ever sent from a test.
const sent: { key: unknown; body: { deviceId: string; recipients: string[]; message: string } }[] = [];
let refuse = 0, status = "pending", phones = [{ _id: "old", enabled: true, lastHeartbeat: "2026-01-01T00:00:00Z" }, { _id: "p1", enabled: true, isDefault: true, brand: "Test", model: "Phone", lastHeartbeat: new Date().toISOString(), deliveryMode: "push", batteryInfo: { percentage: 71 } }];
const fake = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c)).on("end", () => {
    const say = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.headers["x-api-key"] !== "test-key") return say(401, {});
    if (req.url === "/api/v1/gateway/devices") return say(200, { data: phones });
    if (req.url === "/api/v1/billing/usage") return say(200, { messages: { today: { used: 3, limit: 50, remaining: 47 }, period: { used: 9, limit: 300, remaining: 291 } } });
    if (req.url === "/api/v1/gateway/send-sms") { if (refuse) return say(refuse, {}); sent.push({ key: req.headers["x-api-key"], body: JSON.parse(raw) }); return say(200, { data: { success: true, smsBatchId: `b${sent.length}`, recipientCount: 1 } }); }
    if (req.url?.startsWith("/api/v1/gateway/devices/p1/sms-batch/b")) return say(200, { data: { batch: {}, messages: [{ _id: "m", status }] } });
    say(404, {});
  });
});
await new Promise<void>((ok) => fake.listen(0, "127.0.0.1", ok));
Object.assign(process.env, { TEXTBEE_API_KEY: "test-key", TEXTBEE_URL: `http://127.0.0.1:${(fake.address() as { port: number }).port}/` });

const { buildApp } = await import("../src/app.ts");
const { migrate, sql } = await import("../src/db.ts");
const { startLive, stopLive } = await import("../src/live.ts");
const { startJobs, stopJobs } = await import("../src/jobs.ts");
const { firstStart } = await import("../src/sample.ts");
const { smsResultsJob } = await import("../src/alerts.ts");
let app: Awaited<ReturnType<typeof buildApp>>, base = "", cookie = "";

before(async () => {
  await migrate(); await firstStart(); await startJobs();
  app = await buildApp(); await startLive();
  base = await app.listen({ port: 0, host: "127.0.0.1" });
  const r = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "a@test.np", password: "test-password-1" }) });
  cookie = r.headers.get("set-cookie")!.split(";")[0];
  await ward("POST", "/people", { people: [{ name: "No Smartphone", phone: "9700000001", area_id: null }] });
});
after(async () => { await stopLive(); await app.close(); await stopJobs(); await sql.end(); fake.close(); });

/* eslint-disable @typescript-eslint/no-explicit-any */
async function ward(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(`${base}/api/ward${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
async function until(check: () => Promise<boolean>, ms = 8000) { const end = Date.now() + ms; while (!(await check())) { if (Date.now() > end) assert.fail("did not happen in time"); await new Promise((r) => setTimeout(r, 50)); } }
const alert = { level: "warning", practice: true, title_ne: "नदी बढ्दैछ", title_en: "", body_ne: "सुरक्षित ठाउँमा जानुहोस्", body_en: "", area_ids: null, voice_id: null, sms: "without_app", call: "none", escalate_minutes: null, hours: 2 };
const smsOf = async (id: string) => (await ward("GET", `/alerts/${id}`)).body.people.find((p: any) => p.name === "No Smartphone").messages.sms;

test("an alert goes out through the phone, and counts as sent only when the phone says so", async () => {
  const { body: { id } } = await ward("POST", "/alerts", alert);
  await until(async () => (await smsOf(id)) === "handed");
  assert.equal(sent.length, 1); // the 12 sample people get nothing
  assert.deepEqual([sent[0].body.deviceId, sent[0].body.recipients], ["p1", ["+9779700000001"]]); // the default phone, not the old one
  assert.ok(sent[0].body.message.includes("नदी बढ्दैछ"));
  await smsResultsJob();
  assert.equal(await smsOf(id), "handed"); // the phone is off: nobody is told that it was sent
  status = "sent";
  await smsResultsJob();
  assert.equal(await smsOf(id), "sent");
  await ward("POST", `/alerts/${id}/cancel`);
});

test("a used up plan or a failed SMS is shown as failed, and says why", async () => {
  refuse = 429;
  const { body: { id } } = await ward("POST", "/alerts", alert);
  await until(async () => (await smsOf(id)) === "failed");
  assert.equal((await sql`select error from messages where alert_id = ${id} and status = 'failed'`)[0].error, "SMS_LIMIT");
  assert.equal((await ward("POST", "/test-sms", { phone: "9700000001" })).body.code, "SMS_LIMIT");
  refuse = 0; status = "failed";
  assert.equal((await ward("POST", "/test-sms", { phone: "9700000001" })).body.code, "SMS_PHONE_PROBLEM");
  status = "delivered";
  assert.equal((await ward("POST", "/test-sms", { phone: "9700000001" })).body.result, "sent");
  await ward("POST", `/alerts/${id}/cancel`);
});

test("settings show the phone, and a new account needs no SMS code", async () => {
  const { gateway } = (await ward("GET", "/sms-gateway")).body;
  assert.deepEqual([gateway.phone, gateway.online, gateway.battery, gateway.left_today, gateway.left_month], ["Test Phone", true, 71, 47, 291]);
  assert.equal((await ward("GET", "/me")).body.connected.sms, true);
  assert.equal((await fetch(`${base}/api/app/config`).then((r) => r.json() as Promise<any>)).verify_phone, false); // one phone that is off must not stop people from joining
});
