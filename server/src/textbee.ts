import { z } from "zod";
import { config } from "./config.ts";
import { AppError } from "./errors.ts";

// textbee turns an Android phone of the office into the SMS sender: free, from its own SIM. This server asks textbee,
// textbee tells the phone, and the phone sends. So "accepted" is not "sent": the phone can be off. Its answer is asked for later.
export type SmsResult = "handed" | "sent" | "failed";

async function ask<T>(path: string, shape: z.ZodType<T>, body?: object): Promise<T> {
  if (config.sms?.kind !== "textbee") throw new AppError(409, "SMS_NOT_CONNECTED");
  const res = await fetch(`${config.sms.url}/api/v1${path}`, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(15_000), body: body && JSON.stringify(body),
    headers: { "x-api-key": config.sms.key, ...(body ? { "Content-Type": "application/json" } : {}) },
  });
  if (res.status === 401 || res.status === 403) throw new AppError(409, "SMS_KEY_WRONG");
  if (res.status === 429) throw new AppError(409, "SMS_LIMIT"); // the free plan: 50 a day, 300 a month
  if (res.status === 400) throw new AppError(409, "SMS_PHONE_PROBLEM");
  if (!res.ok) throw new Error(`textbee ${res.status}`);
  return shape.parse(await res.json());
}

const Device = z.object({
  _id: z.string(), enabled: z.boolean(), isDefault: z.boolean().default(false), brand: z.string().default(""), model: z.string().default(""), name: z.string().nullish(),
  lastHeartbeat: z.string().nullish(), heartbeatIntervalMinutes: z.number().nullish(), deliveryMode: z.string().nullish(), batteryInfo: z.object({ percentage: z.number().nullish() }).nullish(),
});
// The same choice as textbee makes: the default phone, or else the enabled one that was heard from last.
async function device() {
  const { data } = await ask("/gateway/devices", z.object({ data: z.array(Device) }));
  const on = data.filter((d) => d.enabled).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (b.lastHeartbeat ?? "").localeCompare(a.lastHeartbeat ?? ""));
  return on[0] ?? null;
}
let known: { id: string; until: number } | null = null;
async function deviceId() {
  if (!known || known.until < Date.now()) { const d = await device(); known = d && { id: d._id, until: Date.now() + 5 * 60_000 }; }
  if (!known) throw new AppError(409, "SMS_NO_PHONE");
  return known.id;
}

/** Gives the SMS to the phone. The id belongs to this phone and this SMS, for asking later. */
export async function handOver(phone: string, message: string): Promise<{ id: string }> {
  const deviceId_ = await deviceId();
  const { data } = await ask("/gateway/send-sms", z.object({ data: z.object({ success: z.boolean().default(true), smsBatchId: z.string() }) }), { deviceId: deviceId_, recipients: [phone], message });
  if (!data.success) throw new AppError(409, "SMS_PHONE_PROBLEM");
  return { id: `${deviceId_}/${data.smsBatchId}` };
}
/** What the phone did with it. */
export async function resultOf(id: string): Promise<SmsResult> {
  const [d, batch] = id.split("/");
  const { data } = await ask(`/gateway/devices/${encodeURIComponent(d)}/sms-batch/${encodeURIComponent(batch)}`, z.object({ data: z.object({ messages: z.array(z.object({ status: z.string().nullish() })) }) }));
  const s = data.messages[0]?.status;
  return s === "sent" || s === "delivered" || s === "delivery_failed" ? "sent" : s === "failed" || s === "cancelled" ? "failed" : "handed"; // "unknown" can still change
}

const Left = z.object({ remaining: z.number() });
let last: { until: number; answer: ReturnType<typeof lookAtGateway> } | null = null;
async function lookAtGateway() {
  const [d, usage] = await Promise.all([device(), ask("/billing/usage", z.object({ messages: z.object({ today: Left, period: Left }) })).catch(() => null)]);
  return {
    phone: d && (d.name || `${d.brand} ${d.model}`.trim()), last_seen: d?.lastHeartbeat ?? null, battery: d?.batteryInfo?.percentage ?? null,
    // A phone that has been silent for three of its own reports is most likely off or without internet.
    online: !!d?.lastHeartbeat && d.deliveryMode !== "none" && Date.now() - Date.parse(d.lastHeartbeat) < 3 * 60_000 * Math.max(10, d.heartbeatIntervalMinutes ?? 30),
    left_today: usage?.messages.today.remaining ?? null, left_month: usage?.messages.period.remaining ?? null, // -1: no limit
  };
}
/** For the settings page: is the phone there, and how many SMS are left. Asked at most every 20 seconds. */
export function gateway() {
  if (!last || last.until < Date.now()) { last = { until: Date.now() + 20_000, answer: lookAtGateway() }; last.answer.catch(() => { last = null; }); }
  return last.answer;
}
