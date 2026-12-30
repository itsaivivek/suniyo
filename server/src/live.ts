import type { WebSocket } from "ws";
import { sql, type Sql } from "./db.ts";
import { sendPush } from "./senders.ts";

// Open connections to this server: phones and dashboards. Several servers can run side by side, because
// news travels through Postgres (LISTEN/NOTIFY) and each server passes it on to its own connections.
export type News =
  | { type: "alert"; id: string }
  | { type: "alert_cancelled"; id: string }
  | { type: "person"; person_id: string }                       // something about this person's help request or verification changed
  | { type: "notice"; id: string; person_id: string }
  | { type: "bell"; ward_id: string | null }                    // something new for the staff of a ward, or of the municipality
  | { type: "municipality" }                                    // service requests, supplies or readiness changed
  | { type: "settings" }                                        // system-wide settings such as smsEnabled changed
  | { type: "changed"; ward_id: string; what: "alerts" | "help" | "people" | "risk" | "stock" | "campaigns" }
  | { type: "admin_changed"; what: "wards" | "people" | "alerts" | "help" };

interface Phone { ws: WebSocket; device_id: string; person_id: string }
interface Dashboard { ws: WebSocket; ward_id: string | null; super_admin: boolean }
const phones = new Map<string, Set<Phone>>(); // by person
const dashboards = new Set<Dashboard>();
const alive = new WeakMap<WebSocket, boolean>();

export const phonesHere = () => [...phones.values()].reduce((n, set) => n + set.size, 0);

export async function announce(news: News, db: Sql = sql) {
  await db`select pg_notify('suniyo', ${JSON.stringify(news)})`; // inside a transaction it is sent on commit
}

const say = (ws: WebSocket, message: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)); };
const toPeople = (ids: Iterable<string>, message: object) => {
  for (const id of ids) for (const phone of phones.get(id) ?? []) say(phone.ws, message);
};

export interface AlertForPhone {
  id: string; level: string; practice: boolean; title_ne: string; title_en: string; body_ne: string; body_en: string;
  has_voice: boolean; created_at: Date; expires_at: Date;
}
export const alertColumns = sql`a.id, a.level, a.practice, a.title_ne, a.title_en, a.body_ne, a.body_en,
  a.voice_id is not null as has_voice, a.created_at, a.expires_at`;

export const noticeColumns = sql`n.id, n.page, n.title_ne, n.title_en, n.body_ne, n.body_en, n.created_at`;
// Only when Firebase is connected. Several servers may each try: the phone shows one notice once.
async function pushNotice(id: string, person_id: string) {
  const [n] = await sql`select ${noticeColumns}, d.push_token from notices n join devices d on d.person_id = n.person_id
    where n.id = ${id} and n.person_id = ${person_id} and n.delivered_at is null and d.push_token is not null limit 1`;
  if (!n) return;
  const { push_token, ...notice } = n;
  await sendPush(push_token, { type: "notice", notice: JSON.stringify(notice) }, 86400).catch((e) => console.warn("push:", (e as Error).message));
}

async function onNews(news: News) {
  if (news.type === "alert") {
    const here = [...phones.keys()];
    const [alert] = await sql<AlertForPhone[]>`select ${alertColumns} from alerts a where a.id = ${news.id} and a.cancelled_at is null`;
    if (!alert || !here.length) return;
    const to = await sql<{ person_id: string }[]>`select person_id from recipients where alert_id = ${news.id} and person_id = any(${here}::uuid[])`;
    toPeople(to.map((r) => r.person_id), { type: "alert", alert });
  } else if (news.type === "alert_cancelled") {
    toPeople(phones.keys(), news); // phones that never had it ignore this
  } else if (news.type === "person") {
    toPeople([news.person_id], { type: "help_changed" });
  } else if (news.type === "notice") {
    if (!phones.has(news.person_id)) return void pushNotice(news.id, news.person_id);
    const [notice] = await sql`select ${noticeColumns} from notices n where n.id = ${news.id}`;
    if (notice) toPeople([news.person_id], { type: "notice", notice });
  } else if (news.type === "bell") {
    for (const d of dashboards) if (news.ward_id === null ? d.super_admin : d.ward_id === news.ward_id) say(d.ws, { type: "bell" });
  } else if (news.type === "municipality") {
    for (const d of dashboards) say(d.ws, { type: "changed", what: "municipality" });
  } else if (news.type === "settings") {
    for (const d of dashboards) say(d.ws, { type: "settings" });
  } else if (news.type === "admin_changed") {
    for (const d of dashboards) if (d.super_admin) say(d.ws, news);
  } else {
    for (const d of dashboards) if (d.ward_id === news.ward_id || (d.super_admin && (news.what === "people" || news.what === "alerts" || news.what === "help"))) say(d.ws, news);
    if (news.what === "risk") {
      const here = [...phones.keys()];
      if (!here.length) return;
      const to = await sql<{ id: string }[]>`select id from people where ward_id = ${news.ward_id} and id = any(${here}::uuid[])`;
      toPeople(to.map((r) => r.id), { type: "risk_changed" });
    }
  }
}

export async function addPhone(ws: WebSocket, device: { id: string; person_id: string }) {
  const phone: Phone = { ws, device_id: device.id, person_id: device.person_id };
  const set = phones.get(device.person_id) ?? new Set();
  phones.set(device.person_id, set.add(phone));
  watch(ws, () => { set.delete(phone); if (!set.size && phones.get(device.person_id) === set) phones.delete(device.person_id); });
  ws.on("message", (raw) => void (async () => {
    let m: { type?: string; id?: string };
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.type === "here") await sql`update devices set last_seen_at = now() where id = ${device.id}`;
    if (m.type === "got_notice" && /^[0-9a-f-]{36}$/.test(m.id ?? "")) await sql`update notices set delivered_at = now() where id = ${m.id!} and person_id = ${device.person_id} and delivered_at is null`;
    if (m.type === "got" && /^[0-9a-f-]{36}$/.test(m.id ?? "")) await markDelivered(m.id!, device.person_id);
  })().catch((e) => console.error("phone message:", (e as Error).message)));
  await sendMissed(phone);
}
// Anything sent while this phone had no network comes now. The app ignores an alert it already has.
async function sendMissed({ ws, person_id }: Phone) {
  const missed = await sql<AlertForPhone[]>`
    select ${alertColumns} from recipients r join alerts a on a.id = r.alert_id
     where r.person_id = ${person_id} and r.delivered_at is null and a.cancelled_at is null and a.expires_at > now() order by a.created_at`;
  for (const alert of missed) say(ws, { type: "alert", alert });
  const notices = await sql`select ${noticeColumns} from notices n where n.person_id = ${person_id} and n.delivered_at is null and n.created_at > now() - interval '3 days' order by n.created_at limit 5`;
  for (const notice of notices) say(ws, { type: "notice", notice });
}
export async function markDelivered(alert_id: string, person_id: string) {
  const [changed] = await sql<{ ward_id: string }[]>`
    update recipients r set delivered_at = now() from alerts a
     where a.id = r.alert_id and r.alert_id = ${alert_id} and r.person_id = ${person_id} and r.delivered_at is null returning a.ward_id`;
  if (changed) await announce({ type: "changed", ward_id: changed.ward_id, what: "alerts" });
}
export function addDashboard(ws: WebSocket, ward_id: string | null, super_admin = false) {
  const d = { ws, ward_id, super_admin };
  dashboards.add(d);
  watch(ws, () => dashboards.delete(d));
}

function watch(ws: WebSocket, gone: () => void) {
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));
  ws.on("close", gone);
  ws.on("error", () => ws.terminate());
}
function* everyone() { for (const set of phones.values()) for (const p of set) yield p.ws; for (const d of dashboards) yield d.ws; }

// About every 5 minutes each phone is asked "are you there?". Its answer shows the ward that the phone can be reached,
// and it counts as traffic for hosts that put a quiet server to sleep. Spread out, so not all phones answer at once.
let turn = 0;
export function askPhones(every = 6) {
  turn = (turn + 1) % every;
  let i = 0;
  for (const set of phones.values()) for (const p of set) if (i++ % every === turn) say(p.ws, { type: "hello" });
}

let beat: NodeJS.Timeout | undefined;
let stopListening: (() => Promise<void>) | undefined;
export async function startLive() {
  const listener = await sql.listen("suniyo",
    (text) => void onNews(JSON.parse(text)).catch((e) => console.error("live:", e.message)),
    // Also runs after the database connection was lost and came back: news in between was missed, so catch up.
    () => { for (const set of phones.values()) for (const p of set) void sendMissed(p).catch(() => {}); });
  stopListening = async () => { await listener.unlisten(); };
  beat = setInterval(() => { // drop connections that silently died, keep the others open through proxies
    for (const ws of everyone()) { if (!alive.get(ws)) { ws.terminate(); continue; } alive.set(ws, false); ws.ping(); }
    askPhones();
  }, 45_000); // proxies close a connection that is silent for about 100 seconds
}
export async function stopLive() {
  clearInterval(beat);
  for (const ws of everyone()) ws.close(1001);
  await stopListening?.();
}
