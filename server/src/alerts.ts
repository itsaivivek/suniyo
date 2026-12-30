import { config } from "./config.ts";
import { audit, sql, type Sql } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { addJob } from "./jobs.ts";
import { announce } from "./live.ts";
import { sendPush, sendSms, startCall } from "./senders.ts";
import { isSmsEnabled } from "./settings.ts";
import { resultOf } from "./textbee.ts";
import type { WardStaff } from "./auth.ts";

export type Reach = "none" | "without_app" | "everyone";
export interface NewAlert {
  level: "info" | "watch" | "warning" | "danger"; practice: boolean;
  title_ne: string; title_en: string; body_ne: string; body_en: string;
  area_ids: string[] | null; voice_id: string | null; sms: Reach; call: Reach; escalate_minutes: number | null; hours: number;
}
type Channel = "sms" | "call";

const target = (db: Sql, ward_id: string, areas: string[] | null) =>
  db`p.ward_id = ${ward_id} and (${areas}::uuid[] is null or p.area_id = any(${areas}::uuid[]))`;
const hasApp = (db: Sql) => db`exists (select 1 from devices d where d.person_id = p.id)`;

// How many people an alert would reach, shown before it is sent.
export async function preview(ward_id: string, areas: string[] | null) {
  const [counts] = await sql<{ people: number; with_app: number }[]>`
    select count(*)::int as people, count(*) filter (where ${hasApp(sql)})::int as with_app from people p where ${target(sql, ward_id, areas)}`;
  return counts;
}

// Everything is written in one step. Phones that are connected ring the moment it is saved.
export async function sendAlert(staff: WardStaff, input: NewAlert): Promise<{ id: string }> {
  const id = await sql.begin(async (tx) => {
    if (input.area_ids) {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from areas where ward_id = ${staff.ward_id} and id = any(${input.area_ids}::uuid[])`;
      if (n !== new Set(input.area_ids).size) throw notFound();
    }
    if (input.voice_id) {
      const [voice] = await tx`select 1 from voices where id = ${input.voice_id} and ward_id = ${staff.ward_id}`;
      if (!voice) throw notFound();
    }
    const [alert] = await tx<{ id: string }[]>`
      insert into alerts (ward_id, level, practice, title_ne, title_en, body_ne, body_en, area_ids, voice_id, sms, call, escalate_minutes, created_by, expires_at)
      values (${staff.ward_id}, ${input.level}, ${input.practice}, ${input.title_ne}, ${input.title_en}, ${input.body_ne}, ${input.body_en},
        ${input.area_ids}::uuid[], ${input.voice_id}, ${input.sms}, ${input.call}, ${input.escalate_minutes}, ${staff.id}, now() + ${`${input.hours} hours`}::interval)
      returning id`;
    const added = await tx`
      insert into recipients (alert_id, person_id) select ${alert.id}, p.id from people p where ${target(tx, staff.ward_id, input.area_ids)}`;
    if (!added.count) throw new AppError(409, "NOBODY_HERE");
    if (input.sms !== "none") await queue(tx, alert.id, "sms", input.sms === "without_app" ? "without_app" : "all");
    if (input.call !== "none") await queue(tx, alert.id, "call", input.call === "without_app" ? "without_app" : "all");
    await audit(tx, staff.ward_id, staff.id, "alert_sent", { alert_id: alert.id, level: input.level, people: added.count });
    await announce({ type: "alert", id: alert.id }, tx);
    await announce({ type: "changed", ward_id: staff.ward_id, what: "alerts" }, tx);
    return alert.id;
  });
  if (config.firebase) await addJob("push", { alert_id: id });
  if (input.sms !== "none" && config.sms && await isSmsEnabled()) await addJob("sms", { alert_id: id });
  if (input.call !== "none") await addJob("call", { alert_id: id });
  if (input.escalate_minutes) await addJob("escalate", { alert_id: id, channel: "sms" }, input.escalate_minutes * 60);
  return { id };
}

// Puts an SMS or call in line. One per person and alert, so pressing twice never sends twice.
// Sample people are written down as "sample" and are never contacted.
async function queue(db: Sql, alert_id: string, channel: Channel, who: "all" | "without_app" | "unseen") {
  const smsOn = channel === "sms" ? await isSmsEnabled() : false;
  const ready = channel === "sms" ? !!config.sms && smsOn : !!config.call;
  const disabledReason = channel === "sms" && !!config.sms && !smsOn ? "SMS_DISABLED" : null;
  const rule = who === "without_app" ? db`and not ${hasApp(db)}` : who === "unseen" ? db`and r.seen_at is null and r.reply is null` : db``;
  const added = await db`
    insert into messages (alert_id, person_id, channel, status, error)
    select r.alert_id, r.person_id, ${channel}, case when p.sample then 'sample' when ${ready} then 'queued' else 'not_connected' end,
           case when not p.sample and not ${ready} then ${disabledReason}::text else null end
      from recipients r join people p on p.id = r.person_id where r.alert_id = ${alert_id} ${rule}
    on conflict (alert_id, person_id, channel) do update set status = excluded.status, error = excluded.error, updated_at = now()
     where messages.status in ('failed','no_answer','not_connected')`;
  return added.count;
}

// "Remind": everyone who has not seen it yet gets an SMS or a call.
export async function remind(staff: WardStaff, alert_id: string, channel: Channel) {
  const [alert] = await sql`select 1 from alerts where id = ${alert_id} and ward_id = ${staff.ward_id} and cancelled_at is null and expires_at > now()`;
  if (!alert) throw notFound();
  const people = await queue(sql, alert_id, channel, "unseen");
  await audit(sql, staff.ward_id, staff.id, "alert_reminded", { alert_id, channel, people });
  if (people) await addJob(channel, { alert_id });
  await announce({ type: "changed", ward_id: staff.ward_id, what: "alerts" });
  return { people };
}

export async function cancelAlert(staff: WardStaff, alert_id: string) {
  await sql.begin(async (tx) => {
    const done = await tx`update alerts set cancelled_at = now() where id = ${alert_id} and ward_id = ${staff.ward_id} and cancelled_at is null`;
    if (!done.count) throw notFound();
    await tx`update messages set status = 'cancelled', updated_at = now() where alert_id = ${alert_id} and status = 'queued'`;
    await audit(tx, staff.ward_id, staff.id, "alert_cancelled", { alert_id });
    await announce({ type: "alert_cancelled", id: alert_id }, tx);
    await announce({ type: "changed", ward_id: staff.ward_id, what: "alerts" }, tx);
  });
}

// ---------- background work ----------
interface Running { ward_id: string; level: string; practice: boolean; title_ne: string; title_en: string; body_ne: string; body_en: string; has_voice: boolean;
  expires_at: Date; created_at: Date; escalate_minutes: number | null }
async function running(alert_id: string) {
  const [alert] = await sql<Running[]>`
    select ward_id, level, practice, title_ne, title_en, body_ne, body_en, voice_id is not null as has_voice, expires_at, created_at, escalate_minutes
      from alerts where id = ${alert_id} and cancelled_at is null and expires_at > now()`;
  return alert as Running | undefined;
}
async function each<T>(list: T[], at_once: number, run: (x: T) => Promise<void>) {
  const todo = [...list];
  await Promise.all(Array.from({ length: Math.min(at_once, todo.length) }, async () => { while (todo.length) await run(todo.shift()!); }));
}

export async function pushJob({ alert_id }: { alert_id: string }) {
  const alert = await running(alert_id);
  if (!alert) return;
  const { ward_id: _w, escalate_minutes: _e, ...fields } = alert;
  const data = { type: "alert", alert: JSON.stringify({ id: alert_id, ...fields }) };
  const ttl = Math.max(60, Math.round((alert.expires_at.getTime() - Date.now()) / 1000));
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const devices = await sql<{ id: string; push_token: string }[]>`
      select d.id, d.push_token from recipients r join devices d on d.person_id = r.person_id
       where r.alert_id = ${alert_id} and r.delivered_at is null and d.push_token is not null and d.id > ${after} order by d.id limit 500`;
    if (!devices.length) return;
    after = devices[devices.length - 1].id;
    await each(devices, 50, async (d) => {
      const ok = await sendPush(d.push_token, data, ttl).catch((e) => { console.warn("push:", (e as Error).message); return null; });
      if (ok === false) await sql`update devices set push_token = null where id = ${d.id}`;
    });
  }
}

const smsText = (a: Running) => `${a.practice ? "अभ्यास: " : ""}${a.title_ne}। ${a.body_ne}`.slice(0, 460);

// Homes without the app come first: for them the SMS is the only way, and a phone can send only so many.
// Several workers can share this: each takes its own rows. If one crashed while sending, its rows are taken again
// after 5 minutes: hearing a warning twice is better than not hearing it.
export async function messageJob(channel: Channel, { alert_id }: { alert_id: string }) {
  for (;;) {
    const alert = await running(alert_id);
    if (!alert) return;
    const batch = await sql<{ id: string; phone: string }[]>`
      update messages m set status = 'sending', updated_at = now() from people p
       where p.id = m.person_id and m.id in (select id from messages where alert_id = ${alert_id} and channel = ${channel}
               and (status = 'queued' or (status = 'sending' and updated_at < now() - interval '5 minutes'))
               order by exists (select 1 from devices d where d.person_id = messages.person_id), created_at limit 50 for update skip locked)
      returning m.id, p.phone`;
    if (!batch.length) return;
    await each(batch, channel === "sms" ? 10 : 5, async (m) => {
      try {
        if (channel === "sms" && !(await isSmsEnabled())) {
          await sql`update messages set status = 'not_connected', error = 'SMS_DISABLED', updated_at = now() where id = ${m.id} and status = 'sending'`;
          return;
        }
        const sent = channel === "sms" ? await sendSms(m.phone, smsText(alert)) : await startCall(m.phone, m.id);
        await sql`update messages set status = ${!sent ? "not_connected" : sent.waiting ? "handed" : "sent"}, error = null, provider_id = ${sent?.id ?? null}, updated_at = now() where id = ${m.id} and status = 'sending'`;
      } catch (e) {
        await sql`update messages set status = 'failed', error = ${(e as Error).message.slice(0, 200)}, updated_at = now() where id = ${m.id}`;
      }
    });
    if (channel === "sms" && config.sms?.kind === "textbee") await addJob("sms_results", {}, 12);
    await announce({ type: "changed", ward_id: alert.ward_id, what: "alerts" });
  }
}

// The phone that sends the SMS reports back. Asked 12 seconds after sending and then every minute, for one day.
export async function smsResultsJob() {
  if (config.sms?.kind !== "textbee") return;
  for (const [table, what, parent, key] of [["messages", "alerts", "alerts", "alert_id"], ["campaign_messages", "campaigns", "campaigns", "campaign_id"]] as const) {
    const rows = await sql<{ id: string; provider_id: string; ward_id: string }[]>`
      select m.id, m.provider_id, x.ward_id from ${sql(table)} m join ${sql(parent)} x on x.id = m.${sql(key)}
       where m.status = 'handed' and m.provider_id is not null and m.updated_at > now() - interval '1 day' order by m.updated_at limit 200`;
    const wards = new Set<string>();
    await each(rows, 5, async (m) => {
      const result = await resultOf(m.provider_id).catch((e) => { console.warn("textbee:", (e as Error).message); return "handed" as const; });
      if (result === "handed") return;
      await sql`update ${sql(table)} set status = ${result}, error = ${result === "failed" ? "SMS_PHONE_PROBLEM" : null}, updated_at = now() where id = ${m.id} and status = 'handed'`;
      wards.add(m.ward_id);
    });
    for (const ward_id of wards) await announce({ type: "changed", ward_id, what });
  }
}

// Not seen after some minutes: SMS. Still not seen after the same time again: phone call.
export async function escalateJob({ alert_id, channel }: { alert_id: string; channel: Channel }) {
  const alert = await running(alert_id);
  if (!alert) return;
  if (await queue(sql, alert_id, channel, "unseen")) await addJob(channel, { alert_id });
  if (channel === "sms" && alert.escalate_minutes) await addJob("escalate", { alert_id, channel: "call" }, alert.escalate_minutes * 60);
  await announce({ type: "changed", ward_id: alert.ward_id, what: "alerts" });
}
