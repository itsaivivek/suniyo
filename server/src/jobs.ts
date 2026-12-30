import { PgBoss } from "pg-boss";
import { config } from "./config.ts";
import { sql } from "./db.ts";

// Background work, kept in Postgres: it survives a restart and any number of workers can share it.
interface Jobs {
  push: { alert_id: string };
  sms: { alert_id: string };
  call: { alert_id: string };
  campaign_sms: { campaign_id: string };
  campaign_call: { campaign_id: string };
  escalate: { alert_id: string; channel: "sms" | "call" };
  sms_results: object;
  rivers: object;
  forecast: object;
  cleanup: object;
}
const NAMES: (keyof Jobs)[] = ["push", "sms", "call", "campaign_sms", "campaign_call", "escalate", "sms_results", "rivers", "forecast", "cleanup"];
let boss: PgBoss | undefined;

export async function addJob<K extends keyof Jobs>(name: K, data: Jobs[K], afterSeconds = 0) {
  if (!boss) throw new Error("jobs are not started");
  await boss.send(name, data, afterSeconds ? { startAfter: afterSeconds } : {});
}

export async function startJobs() {
  boss = new PgBoss({ connectionString: config.databaseUrl, max: 5, useListenNotify: true });
  boss.on("error", (e) => console.error("jobs:", e.message));
  await boss.start();
  for (const name of NAMES) await boss.createQueue(name, { notify: true, retryLimit: 3, retryDelay: 5, retryBackoff: true, expireInSeconds: 900 });
  if (!config.worker) return;

  const { pushJob, messageJob, escalateJob, smsResultsJob } = await import("./alerts.ts");
  const { campaignMessageJob } = await import("./campaigns.ts");
  const { refreshAll, refreshForecasts, assessWards } = await import("./rivers.ts");
  const work = async <K extends keyof Jobs>(name: K, run: (data: Jobs[K]) => Promise<void>) => {
    await boss!.work<Jobs[K]>(name, { pollingIntervalSeconds: 2 }, async (jobs) => { for (const job of jobs) await run(job.data); });
  };
  await work("push", pushJob);
  await work("sms", (d) => messageJob("sms", d));
  await work("call", (d) => messageJob("call", d));
  await work("campaign_sms", (d) => campaignMessageJob("sms", d));
  await work("campaign_call", (d) => campaignMessageJob("call", d));
  await work("escalate", escalateJob);
  await work("sms_results", smsResultsJob);
  await work("rivers", refreshAll);
  await work("forecast", async () => { await refreshForecasts(); await assessWards(); });
  await work("cleanup", async () => {
    await sql`delete from readings where measured_at < now() - interval '90 days'`;
    await sql`delete from staff_sessions where expires_at < now()`;
    await sql`delete from phone_codes where expires_at < now()`;
    await sql`delete from verify_links where expires_at < now()`;
    await sql`delete from voices v where created_at < now() - interval '1 day' and not exists (select 1 from alerts a where a.voice_id = v.id) and not exists (select 1 from campaigns c where c.voice_id = v.id)`;
  });
  if (config.sms?.kind === "textbee") await boss.schedule("sms_results", "* * * * *"); else await boss.unschedule("sms_results");
  await boss.schedule("rivers", "*/10 * * * *");
  await boss.schedule("forecast", "5 */3 * * *");
  await boss.schedule("cleanup", "30 3 * * *", null, { tz: "Asia/Kathmandu" });
}
export async function stopJobs() {
  await boss?.stop({ graceful: true, timeout: 10_000 });
  boss = undefined;
}
