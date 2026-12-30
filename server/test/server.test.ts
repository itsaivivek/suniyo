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
const { placeOldWards, placeOf } = await import("../src/places.ts");
const { escalateJob } = await import("../src/alerts.ts");

let app: Awaited<ReturnType<typeof buildApp>>, base = "", cookie = "", superCookie = "";
let areas: { id: string; name_en: string }[], ward_id = "";

before(async () => {
  await migrate(); await migrate(); // twice: the second time must do nothing
  await firstStart(); await placeOldWards(); await startJobs();
  app = await buildApp(); await startLive();
  base = await app.listen({ port: 0, host: "127.0.0.1" });
  const sr = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "super@test.np", password: "super-password-1" }) });
  assert.equal(sr.status, 200);
  superCookie = sr.headers.get("set-cookie")!.split(";")[0];
  const r = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "A@test.np", password: "test-password-1" }) });
  assert.equal(r.status, 200);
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
const admin = (method: string, path: string, body?: unknown) => call(method, `/api/admin${path}`, { cookie: superCookie }, body);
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
  assert.equal((await fetch(`${base}/hooks/campaign-call/${randomUUID()}`, { method: "POST", body: new URLSearchParams({}) })).status, 403);
  const p = await join("Naya Basti");
  await addJob("cleanup", {});
  await until(async () => (await sql`select 1 from pgboss.job where name = 'cleanup' and state = 'completed'`).length > 0, 8000);
  assert.equal((await phone(p.token, "DELETE", "/me")).status, 200);
  assert.equal((await phone(p.token, "GET", "/home")).status, 401);
});

test("the super admin login follows the settings, and a password changed on the dashboard stays", async () => {
  const { config } = await import("../src/config.ts");
  const { checkPassword, hashPassword } = await import("../src/auth.ts");
  // Not through /login: that allows only 10 tries.
  const login = async (email: string, password: string) => checkPassword(password, (await sql`select password_hash from staff where email = ${email}`)[0]?.password_hash);
  const first = { ...config.superAdmin! };
  await sql`update staff set settings_hash = null, password_hash = 'x.x' where role = 'super_admin'`; // made by an older version, with a wrong password
  await firstStart();
  assert.equal(await login(first.email, first.password), true);

  await sql`update staff set password_hash = ${await hashPassword("changed-on-dashboard")} where role = 'super_admin'`;
  await firstStart();
  assert.equal(await login(first.email, "changed-on-dashboard"), true);

  config.superAdmin!.password = "@";
  await firstStart();
  assert.equal(await login(first.email, "@"), false);

  Object.assign(config.superAdmin!, { email: "new@test.np", password: "@#with#signs-1" });
  await firstStart();
  assert.equal(await login("new@test.np", "@#with#signs-1"), true);
  assert.equal(await login(first.email, "changed-on-dashboard"), false);
  assert.equal((await sql`select 1 from staff where role = 'super_admin'`).length, 1);

  Object.assign(config.superAdmin!, first);
  await firstStart();
  const back = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(first) });
  superCookie = back.headers.get("set-cookie")!.split(";")[0];
});

test("municipality super admin approves, rejects and suspends registered wards", async () => {
  assert.equal((await call("GET", "/api/admin/overview", { cookie })).status, 403);
  assert.equal((await call("GET", "/api/ward/overview", { cookie: superCookie })).status, 403);
  assert.equal((await admin("GET", "/overview")).status, 200);

  const municipality_id = (await sql`select municipality_id from wards where id = ${ward_id}`)[0].municipality_id as number;
  const form = { municipality_id, ward_number: 2, phone: "084-000002", admin_name: "Ward Two Admin", email: "ward2@test.np", password: "ward2-password-1", toles: [{ name_ne: "माझ टोल", flood_risk: "high" }], profile: { chairperson: "Test Chair", population: 900 } };
  const reg = await call("POST", "/api/ward/register", {}, form);
  assert.equal(reg.status, 201);
  assert.equal(reg.body.status, "pending");
  assert.ok((await call("GET", "/api/ward/bell", { cookie: superCookie })).body.notices.some((n: any) => n.title_en === "A new ward has registered"));

  // Pending ward cannot log in or appear in public config
  assert.equal((await call("POST", "/api/ward/login", {}, { email: "ward2@test.np", password: "ward2-password-1" })).body.code, "WARD_PENDING");
  assert.ok(!(await call("GET", "/api/public/config", {})).body.wards.some((w: any) => w.id === reg.body.id));

  // The same ward twice is refused
  assert.equal((await call("POST", "/api/ward/register", {}, { ...form, email: "ward2dup@test.np" })).body.code, "WARD_NUMBER_TAKEN");

  // Super admin approves ward 2
  assert.equal((await admin("POST", `/wards/${reg.body.id}/review`, { action: "approve", note: "Verified office" })).status, 200);
  assert.ok((await call("GET", "/api/public/config", {})).body.wards.some((w: any) => w.id === reg.body.id));

  const login2 = await fetch(`${base}/api/ward/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ward2@test.np", password: "ward2-password-1" }) });
  assert.equal(login2.status, 200);
  const ward2Cookie = login2.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await call("GET", "/api/ward/overview", { cookie: ward2Cookie })).status, 200);

  // Suspending immediately revokes existing session
  assert.equal((await admin("POST", `/wards/${reg.body.id}/review`, { action: "suspend", note: "Audit check" })).status, 200);
  assert.equal((await call("GET", "/api/ward/overview", { cookie: ward2Cookie })).status, 401);
  assert.equal((await call("POST", "/api/ward/login", {}, { email: "ward2@test.np", password: "ward2-password-1" })).body.code, "WARD_SUSPENDED");
});

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]).toString("base64");
const person = (more: object) => ({ name: "Ram Test", phone: `97${String(++counter).padStart(8, "0")}`, password: "secret-1", language: "ne", municipality_id: 0, ward_number: 1, ...more });
const signup = (more: object) => call("POST", "/api/app/signup", {}, person(more));
const homeId = async () => (await sql`select municipality_id from wards where id = ${ward_id}`)[0].municipality_id as number;

test("an account: sign up anywhere in Nepal, sign in by phone or email, and nobody can take it over", async () => {
  const municipality_id = await homeId();
  assert.ok(placeOf(municipality_id, 1));
  assert.equal((await call("GET", "/api/public/places", {})).body.length, 7);
  assert.equal((await call("GET", `/api/public/toles?municipality_id=${municipality_id}&ward_number=1`, {})).body.areas.length, 4);

  const near = (await call("POST", "/api/app/nearest", {}, { lat: 27.7049, lng: 85.3073 })).body;
  assert.deepEqual([near.district.name_en, near.municipality.name_en], ["Kathmandu", "Kathmandu"]);
  assert.equal((await call("POST", "/api/app/nearest", {}, { lat: 51, lng: 0 })).status, 404);

  const me = person({ municipality_id, area_id: area("Purano Ghat"), email: "Ram@Test.np" });
  const made = await call("POST", "/api/app/signup", {}, me);
  assert.equal(made.status, 201);
  const home = (await phone(made.body.token, "GET", "/home")).body;
  assert.deepEqual([home.me.email, home.me.area_en, home.me.has_password, home.ward.id, home.ward.status], ["ram@test.np", "Purano Ghat", true, ward_id, "approved"]);

  assert.equal((await call("POST", "/api/app/signup", {}, me)).body.code, "HAS_ACCOUNT");
  assert.equal((await signup({ municipality_id, email: "ram@test.np" })).body.code, "EMAIL_TAKEN");
  assert.equal((await call("POST", "/api/app/register", {}, { name: "Thief", phone: me.phone, ward_id, area_id: area("Purano Ghat"), members: 1, special: [], language: "ne" })).body.code, "PHONE_ALREADY_REGISTERED"); // the old way in

  const help = { id: randomUUID(), kind: "food", people_count: 1 };
  await phone(made.body.token, "POST", "/help", help);
  assert.equal((await call("POST", "/api/app/login", {}, { login: me.phone, password: "wrong" })).body.code, "WRONG_LOGIN");
  for (const login of [me.phone, "RAM@test.np"]) {
    const r = await call("POST", "/api/app/login", {}, { login, password: me.password });
    assert.equal(r.status, 200);
    assert.equal((await phone(r.body.token, "GET", "/home")).body.help[0].id, help.id); // the history comes back
    assert.equal((await phone(made.body.token, "GET", "/home")).status, 401); // the old phone is signed out
  }

  // Forgotten: the ward gives a code. Five wrong tries and the right one is worth nothing.
  const [{ id: person_id }] = await sql`select id from people where email = 'ram@test.np'`;
  const reset = (code: string) => call("POST", "/api/app/password/reset", {}, { phone: me.phone, code, password: "secret-2" });
  let code = (await ward("POST", `/people/${person_id}/link-code`)).body.link_code;
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await reset(wrong)).body.code, "WRONG_CODE");
  assert.equal((await reset(code)).body.code, "WRONG_CODE");
  code = (await ward("POST", `/people/${person_id}/link-code`)).body.link_code;
  assert.equal((await reset(code)).status, 200);
  assert.equal((await reset(code)).body.code, "WRONG_CODE"); // once only
  assert.equal((await call("POST", "/api/app/login", {}, { login: me.phone, password: "secret-2" })).status, 200);
});

test("a ward that has not joined still works for its residents, and takes them over when it registers", async () => {
  const municipality_id = await homeId();
  const r = await signup({ municipality_id, ward_number: 3, tole: "Naya Tole" });
  assert.equal(r.status, 201);
  const home = (await phone(r.body.token, "GET", "/home")).body;
  assert.deepEqual([home.ward.status, home.me.tole, home.contacts.length], ["open", "Naya Tole", 4]);
  assert.equal((await phone(r.body.token, "POST", "/help", { id: randomUUID(), kind: "food", people_count: 1 })).body.code, "WARD_NOT_JOINED");
  assert.equal((await signup({ municipality_id, ward_number: 88 })).status, 404);
  const reg = await call("POST", "/api/ward/register", {}, { municipality_id, ward_number: 3, phone: "084-000003", admin_name: "Three", email: "ward3@test.np", password: "ward3-password-1" });
  assert.equal(reg.body.id, home.ward.id);
  await admin("POST", `/wards/${reg.body.id}/review`, { action: "reject", note: "test" });
  assert.equal((await phone(r.body.token, "GET", "/home")).body.ward.status, "open"); // the family is not lost
  await admin("POST", `/wards/${reg.body.id}/review`, { action: "approve" });
  const after = (await phone(r.body.token, "GET", "/home")).body;
  assert.deepEqual([after.ward.id, after.ward.status, after.me.tole], [reg.body.id, "approved", "Naya Tole"]);
  assert.equal((await admin("GET", `/wards/${reg.body.id}`)).body.people.length, 1);
});

test("KYC in the app, and the phone hears about every step of the ward, also after it was off", async () => {
  const r = await signup({ municipality_id: await homeId(), area_id: area("Simal Tole"), name: "Kyc Test" });
  const token = r.body.token, p = live(token); await p.open;
  const kyc = (more: object = {}) => phone(token, "POST", "/kyc", { id_type: "citizenship", id_number: "12-01-75-1234", consent: true, front: { mime: "image/png", data: png }, ...more });
  assert.equal((await kyc({ front: { mime: "image/png", data: Buffer.from("<html><script>alert(1)</script></html>").toString("base64") } })).body.code, "BAD_DOCUMENT");
  assert.equal((await kyc()).status, 200);
  await phone(token, "PATCH", "/profile", { household: [{ name: "Aama", age: 71, special: ["elderly"] }], members: 2, special: ["elderly"] });
  const found = (await ward("GET", "/people?q=Kyc")).body.people[0];
  assert.deepEqual([found.verification_status, found.has_front_doc, found.household[0].name, found.members], ["pending", true, "Aama", 2]);
  const doc = await fetch(`${base}/api/ward/people/${found.id}/documents/front`, { headers: { cookie } });
  assert.deepEqual([doc.status, doc.headers.get("x-content-type-options")], [200, "nosniff"]);
  const titles = () => p.got.filter((m) => m.type === "notice").map((m) => m.notice.title_en);
  await ward("POST", `/people/${found.id}/verify`, { action: "verify" });
  await until(() => titles().includes("Your identity is verified"));
  assert.equal((await kyc()).body.code, "ALREADY_CHANGED");
  assert.equal((await phone(token, "GET", "/home")).body.me.id_end, "1234"); // never the whole number

  const help = randomUUID();
  await phone(token, "POST", "/help", { id: help, kind: "rescue", people_count: 2 });
  assert.equal((await ward("GET", "/bell")).body.notices[0].title_en, "Help needed: Rescue");
  await ward("POST", `/help/${help}/acknowledge`);
  await ward("POST", `/help/${help}/messages`, { body: "Stay on the roof" });
  await ward("PATCH", `/help/${help}`, { status: "on_the_way", handled_by: "Boat team" });
  await until(() => titles().length === 4);
  assert.deepEqual(titles().slice(1), ["The ward has read your request", "Message from the ward", "Help is on the way: Rescue"]);
  for (const m of p.got) if (m.type === "notice") p.ws.send(JSON.stringify({ type: "got_notice", id: m.notice.id }));
  await until(async () => (await sql`select 1 from notices where person_id = ${found.id} and delivered_at is null`).length === 0);
  p.ws.close();
  await phone(token, "POST", `/help/${help}/messages`, { body: "We are four" });
  assert.deepEqual((await phone(token, "GET", "/home")).body.help[0].messages.map((m: any) => m.from_ward), [true, false]);

  await ward("PATCH", `/help/${help}`, { status: "delivered" }); // the phone is off now
  const again = live(token); await again.open;
  await until(() => again.got.some((m) => m.type === "notice"));
  assert.deepEqual(again.got.filter((m) => m.type === "notice").map((m) => m.notice.title_en), ["The ward says it arrived: Rescue"]);
  again.ws.close();
  const other = await signup({ municipality_id: await homeId() });
  assert.equal((await phone(other.body.token, "POST", `/help/${help}/messages`, { body: "x" })).status, 404);
});

test("campaigns reach people without the app, and never the sample people", async () => {
  await ward("POST", "/people", { people: [{ name: "Verified Paper", phone: "9700000901", area_id: area("Purano Ghat"), verification_status: "verified" }] });
  const camp = await ward("POST", "/campaigns", { title: "Install app drive", message_ne: "कृपया सुनियो एप राख्नुहोस्।", message_en: "", audience: "verified_without_app", area_ids: null, voice_id: null, sms: true, call: true });
  assert.equal(camp.status, 201);
  const { recipients } = (await ward("GET", `/campaigns/${camp.body.id}`)).body;
  assert.deepEqual(recipients.find((r: any) => r.name === "Verified Paper").messages, { sms: "not_connected", call: "not_connected" });
  assert.ok(recipients.filter((r: any) => r.sample).every((r: any) => r.messages.sms === "sample"));
  // A number the ward already checked cannot be claimed without its code.
  assert.equal((await signup({ municipality_id: await homeId(), phone: "9700000901" })).body.code, "PHONE_ALREADY_REGISTERED");
});

test("municipality and ward: ask, answer, send from the store, and the store never goes below zero", async () => {
  for (const [m, p] of [["GET", "/readiness"], ["GET", "/supplies"], ["GET", "/services"], ["POST", "/messages"]]) assert.equal((await call(m, `/api/admin${p}`, { cookie })).status, 403, p);
  assert.equal((await admin("POST", "/partners", { name: "Test Red Cross", kind: "red_cross" })).status, 201);
  const partner = (await admin("GET", "/supplies")).body.partners[0];
  const move = (more: object) => admin("POST", "/supplies", { direction: "in", item: "food", qty: 100, partner_id: null, ward_id: null, ...more });
  assert.equal((await move({})).body.code, "FROM_OR_TO");
  assert.equal((await move({ partner_id: partner.id })).status, 201);
  const left = async () => (await admin("GET", "/supplies")).body.store.find((x: any) => x.item === "food").left;

  await ward("POST", "/services", { kind: "food", qty: 30, urgent: true, note: "Flood in Purano Ghat" });
  const ask = (await admin("GET", "/services")).body.requests[0];
  assert.deepEqual([ask.kind, ask.qty, ask.status], ["food", 30, "new"]);
  assert.equal((await admin("POST", `/services/${ask.id}`, { status: "sent", from_store: 500 })).body.code, "NOT_ENOUGH_STOCK");
  assert.equal((await admin("POST", `/services/${ask.id}`, { status: "sent", from_store: 30, answer: "By truck" })).status, 200);
  assert.equal(await left(), 70);
  assert.equal((await ward("GET", "/help")).body.organisations.find((o: any) => o.name.includes("Municipality")).stock.food, 30);
  assert.equal((await ward("GET", "/bell")).body.notices[0].body, "By truck");
  assert.equal((await ward("POST", `/services/${ask.id}/done`)).status, 200);
  const both = await Promise.all([1, 2, 3].map(() => move({ direction: "out", ward_id, qty: 40 })));
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal(await left(), 30);
  assert.equal((await admin("PUT", "/readiness", { key: "boats", done: true, note: "2 boats" })).status, 200);
  const ready = (await admin("GET", "/readiness")).body;
  assert.equal(ready.checks.find((c: any) => c.key === "boats").done, true);
  assert.ok(ready.wards.some((w: any) => w.id === ward_id));
  assert.ok((await admin("POST", "/messages", { ward_id: null, body: "Meeting at 4" })).body.wards >= 1);
  await ward("POST", "/bell/read");
  assert.ok((await ward("GET", "/bell")).body.notices.every((n: any) => n.read_at));
});
