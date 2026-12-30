import type { WardStaff } from "./auth.ts";
import { config } from "./config.ts";
import { audit, sql, type Sql } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { addJob } from "./jobs.ts";
import { announce } from "./live.ts";
import { sendSms, startCall } from "./senders.ts";
import { isSmsEnabled } from "./settings.ts";

export type Audience = "without_app" | "verified_without_app" | "unverified" | "pending_verification" | "all_non_verified";
export interface NewCampaign {
  title: string;
  message_ne: string;
  message_en: string;
  audience: Audience;
  area_ids: string[] | null;
  voice_id: string | null;
  sms: boolean;
  call: boolean;
}
type Channel = "sms" | "call";

const hasApp = (db: Sql) => db`exists (select 1 from devices d where d.person_id = p.id)`;

function audienceRule(db: Sql, audience: Audience) {
  switch (audience) {
    case "without_app":
      return db`not ${hasApp(db)}`;
    case "verified_without_app":
      return db`p.verification_status = 'verified' and not ${hasApp(db)}`;
    case "unverified":
      return db`p.verification_status = 'unverified'`;
    case "pending_verification":
      return db`p.verification_status = 'pending'`;
    case "all_non_verified":
      return db`(p.verification_status <> 'verified' or not ${hasApp(db)})`;
  }
}

function target(db: Sql, ward_id: string, audience: Audience, areas: string[] | null) {
  return db`p.ward_id = ${ward_id} and (${areas}::uuid[] is null or p.area_id = any(${areas}::uuid[])) and ${audienceRule(db, audience)}`;
}

export async function previewCampaign(ward_id: string, audience: Audience, areas: string[] | null) {
  const [counts] = await sql<{ people: number; sample: number; real: number }[]>`
    select count(*)::int as people,
           count(*) filter (where p.sample)::int as sample,
           count(*) filter (where not p.sample)::int as real
      from people p where ${target(sql, ward_id, audience, areas)}`;
  return counts;
}

export async function sendCampaign(staff: WardStaff, input: NewCampaign): Promise<{ id: string; people: number }> {
  if (!input.sms && !input.call) throw new AppError(400, "CHOOSE_CHANNEL");
  const smsOn = input.sms ? await isSmsEnabled() : false;
  const smsReady = !!config.sms && smsOn;
  const smsDisabledReason = !!config.sms && !smsOn ? "SMS_DISABLED" : null;
  const result = await sql.begin(async (tx) => {
    if (input.area_ids) {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from areas where ward_id = ${staff.ward_id} and id = any(${input.area_ids}::uuid[])`;
      if (n !== new Set(input.area_ids).size) throw notFound();
    }
    if (input.voice_id) {
      const [voice] = await tx`select 1 from voices where id = ${input.voice_id} and ward_id = ${staff.ward_id}`;
      if (!voice) throw notFound();
    }
    const recipients = await tx<{ id: string }[]>`
      select p.id from people p where ${target(tx, staff.ward_id, input.audience, input.area_ids)}`;
    if (!recipients.length) throw new AppError(409, "NOBODY_HERE");

    const [campaign] = await tx<{ id: string }[]>`
      insert into campaigns (ward_id, title, message_ne, message_en, audience, area_ids, voice_id, sms, call, created_by)
      values (${staff.ward_id}, ${input.title}, ${input.message_ne}, ${input.message_en}, ${input.audience},
        ${input.area_ids}::uuid[], ${input.voice_id}, ${input.sms}, ${input.call}, ${staff.id})
      returning id`;

    if (input.sms) {
      await tx`
        insert into campaign_messages (campaign_id, person_id, channel, status, error)
        select ${campaign.id}, p.id, 'sms', case when p.sample then 'sample' when ${smsReady} then 'queued' else 'not_connected' end,
               case when not p.sample and not ${smsReady} then ${smsDisabledReason}::text else null end
          from people p where ${target(tx, staff.ward_id, input.audience, input.area_ids)}
        on conflict (campaign_id, person_id, channel) do nothing`;
    }
    if (input.call) {
      await tx`
        insert into campaign_messages (campaign_id, person_id, channel, status)
        select ${campaign.id}, p.id, 'call', case when p.sample then 'sample' when ${!!config.call} then 'queued' else 'not_connected' end
          from people p where ${target(tx, staff.ward_id, input.audience, input.area_ids)}
        on conflict (campaign_id, person_id, channel) do nothing`;
    }
    await audit(tx, staff.ward_id, staff.id, "campaign_sent", {
      campaign_id: campaign.id, audience: input.audience, people: recipients.length, sms: input.sms, call: input.call,
    });
    await announce({ type: "changed", ward_id: staff.ward_id, what: "campaigns" }, tx);
    return { id: campaign.id, people: recipients.length };
  });

  if (input.sms && smsReady) await addJob("campaign_sms", { campaign_id: result.id });
  if (input.call && config.call) await addJob("campaign_call", { campaign_id: result.id });
  return result;
}

async function each<T>(list: T[], at_once: number, run: (x: T) => Promise<void>) {
  const todo = [...list];
  await Promise.all(Array.from({ length: Math.min(at_once, todo.length) }, async () => { while (todo.length) await run(todo.shift()!); }));
}

export async function campaignMessageJob(channel: Channel, { campaign_id }: { campaign_id: string }) {
  for (;;) {
    const [campaign] = await sql<{ ward_id: string; message_ne: string }[]>`
      select ward_id, message_ne from campaigns where id = ${campaign_id}`;
    if (!campaign) return;
    const batch = await sql<{ id: string; phone: string }[]>`
      update campaign_messages m set status = 'sending', updated_at = now() from people p
       where p.id = m.person_id and m.id in (
         select id from campaign_messages where campaign_id = ${campaign_id} and channel = ${channel}
           and (status = 'queued' or (status = 'sending' and updated_at < now() - interval '5 minutes'))
         order by created_at limit 50 for update skip locked)
      returning m.id, p.phone`;
    if (!batch.length) return;
    const text = campaign.message_ne.slice(0, 460);
    await each(batch, channel === "sms" ? 10 : 5, async (m) => {
      try {
        if (channel === "sms" && !(await isSmsEnabled())) {
          await sql`update campaign_messages set status = 'not_connected', error = 'SMS_DISABLED', updated_at = now() where id = ${m.id} and status = 'sending'`;
          return;
        }
        const sent = channel === "sms" ? await sendSms(m.phone, text) : await startCall(m.phone, m.id, "campaign-call");
        await sql`update campaign_messages set status = ${!sent ? "not_connected" : sent.waiting ? "handed" : "sent"}, error = null, provider_id = ${sent?.id ?? null}, updated_at = now() where id = ${m.id} and status = 'sending'`;
      } catch (e) {
        await sql`update campaign_messages set status = 'failed', error = ${(e as Error).message.slice(0, 200)}, updated_at = now() where id = ${m.id}`;
      }
    });
    if (channel === "sms" && config.sms?.kind === "textbee") await addJob("sms_results", {}, 12);
    await announce({ type: "changed", ward_id: campaign.ward_id, what: "campaigns" });
  }
}
