import { buildApp } from "./app.ts";
import { config } from "./config.ts";
import { migrate, sql } from "./db.ts";
import { addJob, startJobs, stopJobs } from "./jobs.ts";
import { startLive, stopLive } from "./live.ts";
import { placeOldWards } from "./places.ts";
import { firstStart } from "./sample.ts";
import { connected } from "./senders.ts";

await migrate();
await firstStart();
await placeOldWards();
await startJobs();
const app = config.web ? await buildApp() : null;
if (app) {
  await startLive();
  await app.listen({ port: config.port, host: "0.0.0.0" });
  console.log(`Suniyo is running on ${config.publicUrl}`);
}
if (config.worker) { await addJob("rivers", {}); await addJob("forecast", {}, 15); }
console.log(`Connected: SMS ${connected.sms ? "yes" : "no"}, calls ${connected.call ? "yes" : "no"}, Firebase ${connected.push ? "yes" : "no"}`);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  void (async () => { await stopLive(); await app?.close(); await stopJobs(); await sql.end({ timeout: 5 }); process.exit(0); })();
});
