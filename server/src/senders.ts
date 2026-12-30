import { createHmac, timingSafeEqual } from "node:crypto";
import { JWT } from "google-auth-library";
import { config } from "./config.ts";
import { isSmsEnabled } from "./settings.ts";
import { handOver } from "./textbee.ts";

// The outside world: SMS, phone calls and Firebase push. Each one returns null when it is not connected,
// so the dashboard can say "not connected" and never pretends that something was sent.
/** waiting: a phone has the SMS, and has not said yet that it went out. */
export interface Sent { id: string | null; waiting?: boolean }
export const connected = { sms: !!config.sms, call: !!config.call, push: !!config.firebase };

const timeout = () => AbortSignal.timeout(15_000);

export async function sendSms(phone: string, text: string): Promise<Sent | null> {
  if (!config.sms) return null;
  if (!(await isSmsEnabled())) return null;
  if (config.sms.kind === "textbee") return { ...await handOver(phone, text), waiting: true };
  if (config.sms.kind === "sparrow") {
    const res = await fetch("https://api.sparrowsms.com/v2/sms/", {
      method: "POST", signal: timeout(),
      body: new URLSearchParams({ token: config.sms.token, from: config.sms.from, to: phone.replace("+977", ""), text }),
    });
    const answer = (await res.json().catch(() => ({}))) as { response_code?: number; response?: string };
    if (!res.ok || (answer.response_code && answer.response_code !== 200)) throw new Error(`sparrow ${answer.response_code ?? res.status}`);
    return { id: null };
  }
  return twilio("Messages", { To: phone, From: config.sms.from, Body: text });
}

export async function startCall(phone: string, message_id: string, hookPath = "call"): Promise<Sent | null> {
  if (!config.call) return null;
  return twilio("Calls", {
    To: phone, From: config.call.from, Timeout: "30",
    Url: `${config.publicUrl}/hooks/${hookPath}/${message_id}`, StatusCallback: `${config.publicUrl}/hooks/${hookPath}/${message_id}/status`,
  });
}

async function twilio(what: "Messages" | "Calls", form: Record<string, string>): Promise<Sent> {
  const { sid, token } = (config.call ?? config.sms) as { sid: string; token: string };
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/${what}.json`, {
    method: "POST", signal: timeout(), body: new URLSearchParams(form),
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
  });
  const answer = (await res.json().catch(() => ({}))) as { sid?: string; code?: number };
  if (!res.ok) throw new Error(`twilio ${answer.code ?? res.status}`); // the code only: messages can contain the number
  return { id: answer.sid ?? null };
}

// Twilio signs every request with our token. Anything else must not be able to answer for a family.
export function fromTwilio(path: string, form: Record<string, string>, signature: string | undefined): boolean {
  if (!config.call || !signature) return false;
  const text = config.publicUrl + path + Object.keys(form).sort().map((k) => k + form[k]).join("");
  const expected = createHmac("sha1", config.call.token).update(text).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const google = config.firebase && new JWT({
  email: config.firebase.account.client_email, key: config.firebase.account.private_key,
  scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
});

// Returns false when the push address is no longer valid (app removed).
export async function sendPush(push_token: string, data: Record<string, string>, ttlSeconds: number): Promise<boolean | null> {
  if (!google || !config.firebase) return null;
  const { token } = await google.getAccessToken();
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${config.firebase.account.project_id}/messages:send`, {
    method: "POST", signal: timeout(), headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token: push_token, data, android: { priority: "HIGH", ttl: `${ttlSeconds}s` } } }),
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`firebase ${res.status}`);
  return true;
}
