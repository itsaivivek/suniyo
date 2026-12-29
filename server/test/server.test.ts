import "./setup.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import WebSocket from "ws";

const { buildApp } = await import("../src/app.ts");
const { migrate, sql } = await import("../src/db.ts");
const { askPhones, startLive, stopLive } = await import("../src/live.ts");
const { startJobs, stopJobs, addJob } = await import("../src/jobs.ts");
const { firstStart } = await import("../src/sample.ts");
const { escalateJob } = await import("../src/alerts.ts");

let app: Awaited<ReturnType<typeof buildApp>>, base = "", cookie = "";
let areas: { id: string; name_en: string }[], ward_id = "";

before(async () => {
  await migrate(); await migrate(); // twice: the second time must do nothing
  await firstStart(); await startJobs();
  app = await buildApp(); await startLive();
  base = await app.listen({ port: 0, host: "127.0.0.1" });
  const r = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "A@test.np", password: "test-password-1" }) });
  cookie = r.headers.get("set-cookie")!.split(";")[0];
  const me = (await ward("GET", "/me")).body;
  areas = me.areas; ward_id = me.ward.id;
});
after(async () => { await stopLive(); await app.close(); await stopJobs(); await sql.end(); });

/* eslint-disable @typescript-eslint/no-explicit-any */
async function call(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ward = (method: string, path: string, body?: unknown) => call(method, `/api/ward${path}`, { cookie }, body);
const phone = (token: string, method: string, path: string, body?: unknown) => call(method, `/api/app${path}`, { authorization: `Bearer ${token}` }, body);
const area = (name: string) => areas.find((a) => a.name_en === name)!.id;
let counter = 0;
async function join(area_name: string) { // numbers made up for the test, in a separate database, with SMS off
  const number = `98${String(++counter).padStart(8, "0")}`;
  const r = await call("POST", "/api/app/register", {}, { name: `Tester ${counter}`, phone: number, ward_id, area_id: area(area_name), members: 4, special: ["elderly"], language: "ne" });
  assert.equal(r.status, 201);
  return { token: r.body.token as string, number };
}
function live(token: string) {
  const got: any[] = [];
  const ws = new WebSocket(`${base.replace("http", "ws")}/api/app/live`, { headers: { authorization: `Bearer ${token}` } });
  ws.on("message", (m) => { const x = JSON.parse(String(m)); got.push(x); if (x.type === "alert") ws.send(JSON.stringify({ type: "got", id: x.alert.id })); });
  return { got, ws, open: new Promise((ok, no) => { ws.on("open", ok); ws.on("error", no); }) };
}
async function until(check: () => Promise<boolean> | boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!(await check())) { if (Date.now() > end) assert.fail("did not happen in time"); await new Promise((r) => setTimeout(r, 25)); }
}
const alert = (more: object = {}) => ({ level: "warning", practice: true, title_ne: "नदी बढ्दैछ", title_en: "River rising", body_ne: "सुरक्षित ठाउँमा जानुहोस्", body_en: "Move to a safe place",
  area_ids: null, voice_id: null, sms: "none", call: "none", escalate_minutes: null, hours: 2, ...more });

test("nothing is open without signing in", async () => {
  for (const [m, p] of [["GET", "/overview"], ["GET", "/people"], ["POST", "/alerts"], ["GET", "/help"], ["GET", "/settings"]]) assert.equal((await call(m, `/api/ward${p}`, {})).status, 401, p);
  assert.equal((await call("GET", "/api/app/home", { authorization: "Bearer wrong" })).status, 401);
  assert.equal((await call("POST", "/api/ward/login", {}, { email: "a@test.np", password: "wrong" })).status, 401);
  await assert.rejects(live("wrong").open);
});

test("an alert reaches a connected phone at once, only in the chosen area, and the ward sees the answer", async () => {
  const [near, far] = [await join("Purano Ghat"), await join("Naya Basti")];
  const [a, b] = [live(near.token), live(far.token)];
  await Promise.all([a.open, b.open]);
  const t = Date.now();
  const sent = await ward("POST", "/alerts", alert({ area_ids: [area("Purano Ghat")] }));
  assert.equal(sent.status, 201);
  await until(() => a.got.some((m) => m.type === "alert"));
  assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
  await until(async () => (await ward("GET", `/alerts/${sent.body.id}`)).body.alert.delivered === 1); // the phone itself confirmed
  assert.equal(b.got.filter((m) => m.type === "alert").length, 0);
  await phone(near.token, "POST", `/alerts/${sent.body.id}/reply`, { reply: "need_help" });
  const after = (await ward("GET", `/alerts/${sent.body.id}`)).body;
  assert.equal(after.alert.need_help, 1);
  assert.equal(after.people[0].reply, "need_help"); // first in the list
  assert.equal((await phone(far.token, "POST", `/alerts/${sent.body.id}/reply`, { reply: "safe" })).status, 404);
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
  await until(() => a.got.some((m) => m.type === "alert_cancelled"));
  a.ws.close(); b.ws.close();
});

test("a phone that had no network gets the alert when it comes back, once", async () => {
  const p = await join("Simal Tole");
  const sent = await ward("POST", "/alerts", alert());
  const first = live(p.token); await first.open;
  await until(() => first.got.some((m) => m.alert?.id === sent.body.id));
  await until(async () => (await ward("GET", `/alerts/${sent.body.id}`)).body.alert.delivered >= 1);
  first.ws.close();
  const again = live(p.token); await again.open;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(again.got.filter((m) => m.alert?.id === sent.body.id).length, 0);
  again.ws.close();
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
});

test("a connected phone answers that it is there", async () => {
  const p = await join("Naya Basti");
  const phone = live(p.token); await phone.open;
  phone.ws.on("message", (m) => { if (JSON.parse(String(m)).type === "hello") phone.ws.send(JSON.stringify({ type: "here" })); });
  const seen = async () => (await sql`select d.last_seen_at from devices d join people x on x.id = d.person_id where x.phone like ${`%${p.number}`}`)[0].last_seen_at as Date;
  await sql`update devices set last_seen_at = now() - interval '1 day'`;
  askPhones(1);
  await until(async () => Date.now() - (await seen()).getTime() < 60_000);
  phone.ws.close();
});

test("someone who joins during an alert hears it too", async () => {
  const sent = await ward("POST", "/alerts", alert());
  const p = await join("Bagar Tole");
  assert.ok((await phone(p.token, "GET", "/home")).body.alerts.some((a: any) => a.id === sent.body.id));
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
});

test("SMS that is not connected is never shown as sent, and sample people are never contacted", async () => {
  await ward("POST", "/people", { people: [{ name: "No Smartphone", phone: "9700000001", area_id: area("Purano Ghat") }] });
  const sent = await ward("POST", "/alerts", alert({ sms: "without_app", call: "without_app" }));
  const { people } = (await ward("GET", `/alerts/${sent.body.id}`)).body;
  assert.deepEqual(people.find((p: any) => p.name === "No Smartphone").messages, { sms: "not_connected", call: "not_connected" });
  assert.ok(people.filter((p: any) => p.sample).every((p: any) => p.messages.sms === "sample" && p.messages.call === "sample"));
  assert.ok(people.filter((p: any) => p.with_app).every((p: any) => !p.messages));
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
});

test("escalation goes only to people who have not seen it", async () => {
  const [seen, unseen] = [await join("Purano Ghat"), await join("Purano Ghat")];
  const sent = await ward("POST", "/alerts", alert({ level: "danger", escalate_minutes: 3 }));
  await phone(seen.token, "POST", `/alerts/${sent.body.id}/seen`);
  await escalateJob({ alert_id: sent.body.id, channel: "sms" });
  const { people } = (await ward("GET", `/alerts/${sent.body.id}`)).body;
  const of = (n: string) => people.find((p: any) => p.phone.endsWith(n));
  assert.equal(of(seen.number).messages, null);
  assert.equal(of(unseen.number).messages.sms, "not_connected");
  const jobs = await sql`select data, start_after - created_on as wait from pgboss.job where name = 'escalate' and data->>'alert_id' = ${sent.body.id}`;
  assert.deepEqual(jobs.map((j) => j.data.channel).sort(), ["call", "sms"]);
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
  await escalateJob({ alert_id: sent.body.id, channel: "call" }); // cancelled: nobody is called any more
  assert.equal((await sql`select 1 from messages where alert_id = ${sent.body.id} and channel = 'call'`).length, 0);
});

test("help: sent twice counts once, stock, repeat check, and only the family closes it", async () => {
  const p = await join("Bagar Tole");
  const request = { id: randomUUID(), kind: "food", people_count: 4, note: "पानी घरमा पस्यो" };
  await phone(p.token, "POST", "/help", request);
  await phone(p.token, "POST", "/help", request);
  const { requests, organisations } = (await ward("GET", "/help")).body;
  assert.equal(requests.filter((h: any) => h.id === request.id).length, 1);
  const rc = organisations.find((o: any) => o.name === "Sample Red Cross"), ngo = organisations.find((o: any) => o.name === "Sample Relief NGO");
  const stock = async (o: any) => (await ward("GET", "/help")).body.organisations.find((x: any) => x.id === o.id).stock.food;
  assert.equal((await ward("PATCH", `/help/${request.id}`, { status: "on_the_way", organisation_id: rc.id, qty: 999 })).body.code, "NOT_ENOUGH_STOCK");
  assert.equal((await ward("PATCH", `/help/${request.id}`, { status: "on_the_way", organisation_id: rc.id, qty: 2 })).status, 200);
  assert.equal(await stock(rc), 78);
  await ward("PATCH", `/help/${request.id}`, { status: "delivered" });
  await phone(p.token, "POST", `/help/${request.id}/received`, { received: false });
  let mine = (await phone(p.token, "GET", "/home")).body.help[0];
  assert.deepEqual([mine.status, mine.not_received], ["new", 1]); // open again
  await ward("PATCH", `/help/${request.id}`, { status: "on_the_way", organisation_id: rc.id, qty: 2 });
  await phone(p.token, "POST", `/help/${request.id}/received`, { received: true });
  mine = (await phone(p.token, "GET", "/home")).body.help[0];
  assert.equal(mine.status, "received");

  const second = randomUUID();
  await phone(p.token, "POST", "/help", { id: second, kind: "food", people_count: 4 });
  const stopped = await ward("PATCH", `/help/${second}`, { status: "on_the_way", organisation_id: ngo.id, qty: 2 });
  assert.deepEqual([stopped.status, stopped.body.code, stopped.body.given.organisation], [409, "GIVEN_RECENTLY", "Sample Red Cross"]);
  assert.equal(await stock(ngo), 60);
  assert.equal((await ward("PATCH", `/help/${second}`, { status: "on_the_way", organisation_id: ngo.id, qty: 2, give_again: true })).status, 200);
  await ward("PATCH", `/help/${second}`, { status: "cancelled" });
  assert.equal(await stock(ngo), 60); // cancelled: back in stock
});

test("help: the place where the family is reaches the ward, also when it is found after asking", async () => {
  const p = await join("Naya Basti"), other = await join("Naya Basti");
  const request = { id: randomUUID(), kind: "rescue", people_count: 2 };
  const seen = async () => (await ward("GET", "/help")).body.requests.find((h: any) => h.id === request.id);
  const place = (h: any) => [h.lat, h.lng, h.accuracy];
  const send = (token: string, more: object) => phone(token, "POST", "/help", { ...request, ...more });
  await send(p.token, {}); // asked before the phone knew where it is
  assert.deepEqual([...place(await seen()), (await seen()).place_at], [null, null, null, null]);

  await send(p.token, { lat: 28.5, lng: 81.1, accuracy: 12.5, place_age: 60 });
  const first = await seen();
  assert.deepEqual(place(first), [28.5, 81.1, 12.5]);
  assert.ok(Math.abs(Date.now() - 60_000 - Date.parse(first.place_at)) < 5000);
  assert.equal(first.area_en, "Naya Basti"); // the registered tole stays beside it

  await send(p.token, { lat: 28.9, lng: 81.9, accuracy: 5, place_age: 600 }); // older: ignored
  await send(p.token, {}); // sent again without a place: nothing is lost
  await send(other.token, { lat: 1, lng: 1, accuracy: 1, place_age: 0 }); // somebody else
  assert.equal((await send(p.token, { lat: 95, lng: 81 })).status, 400);
  assert.deepEqual(place(await seen()), [28.5, 81.1, 12.5]);

  await send(p.token, { lat: 28.6, lng: 81.2, accuracy: 8, place_age: 0 }); // moved
  assert.deepEqual(place(await seen()), [28.6, 81.2, 8]);
  await phone(p.token, "POST", `/help/${request.id}/cancel`);
  await send(p.token, { lat: 28.7, lng: 81.3, accuracy: 8, place_age: 0 }); // finished: the place is not followed any more
  assert.deepEqual(place(await seen()), [28.6, 81.2, 8]);

  const old = { id: randomUUID(), kind: "food", people_count: 1, lat: 28.5, lng: 81.1 }; // app 1.1.0
  assert.equal((await phone(p.token, "POST", "/help", old)).status, 201);
  const h = (await ward("GET", "/help")).body.requests.find((x: any) => x.id === old.id);
  assert.deepEqual([h.lat, h.accuracy, h.place_at], [28.5, null, null]);
});

test("typing someone else's number shows nothing about them", async () => {
  const p = await join("Naya Basti");
  await phone(p.token, "POST", "/help", { id: randomUUID(), kind: "medical", people_count: 1, note: "private" });
  const other = await call("POST", "/api/app/register", {}, { name: "Someone Else", phone: p.number, ward_id, area_id: area("Naya Basti"), members: 1, special: [], language: "ne" });
  assert.equal((await phone(other.body.token, "GET", "/home")).body.help.length, 0);
  assert.equal((await phone(p.token, "GET", "/home")).status, 401); // the old phone is signed out
});

test("one ward cannot see or change another ward", async () => {
  const { hashPassword } = await import("../src/auth.ts");
  const [w] = await sql`insert into wards (name_ne, name_en, lat, lng) values ('अर्को', 'Other', 28, 82) returning id`;
  await sql`insert into staff (ward_id, name, email, password_hash, role) values (${w.id}, 'B', 'b@test.np', ${await hashPassword("test-password-2")}, 'officer')`;
  const r = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "b@test.np", password: "test-password-2" }) });
  const theirs = { cookie: r.headers.get("set-cookie")!.split(";")[0] };
  const sent = await ward("POST", "/alerts", alert());
  assert.equal((await call("GET", `/api/ward/alerts/${sent.body.id}`, theirs)).status, 404);
  assert.equal((await call("POST", `/api/ward/alerts/${sent.body.id}/cancel`, theirs)).status, 404);
  assert.equal((await call("POST", "/api/ward/alerts", theirs, alert({ area_ids: [area("Purano Ghat")] }))).status, 404);
  assert.equal((await call("GET", "/api/ward/people", theirs)).body.people.length, 0);
  assert.equal((await call("POST", "/api/ward/staff", theirs, { name: "X", email: "x@test.np", password: "0123456789", role: "admin" })).status, 403);
  await ward("POST", `/alerts/${sent.body.id}/cancel`);
});

test("a call answer that Twilio did not sign is refused, and the background queue works", async () => {
  assert.equal((await fetch(`${base}/hooks/call/${randomUUID()}`, { method: "POST", body: new URLSearchParams({ Digits: "1" }) })).status, 403);
  const p = await join("Naya Basti");
  await addJob("cleanup", {});
  await until(async () => (await sql`select 1 from pgboss.job where name = 'cleanup' and state = 'completed'`).length > 0, 8000);
  assert.equal((await phone(p.token, "DELETE", "/me")).status, 200);
  assert.equal((await phone(p.token, "GET", "/home")).status, 401);
});
