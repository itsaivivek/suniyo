import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Spaces around a value come from copying "NAME= value" to a host. They are never meant.
const blank = (v: unknown) => (typeof v === "string" ? v.trim() || undefined : v);
// Settings copied from a computer to a host still say "localhost". There that means the empty container itself.
const onHost = !!process.env.RENDER;
const local = (v: unknown) => typeof v === "string" && /^\w+:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(v);
if (onHost && local(process.env.DATABASE_URL)) {
  console.error("DATABASE_URL points to localhost, but there is no database inside this server.\nCreate a Postgres database in Render and paste its Internal Database URL into DATABASE_URL.");
  process.exit(1);
}
const text = z.preprocess(blank, z.string().optional());

const env = z.object({
  DATABASE_URL: z.string(),
  PORT: z.coerce.number().default(4000),
  PUBLIC_URL: z.preprocess((v) => (onHost && local(v) ? undefined : blank(v)) ?? process.env.RENDER_EXTERNAL_URL, z.url().default("http://localhost:4000")).transform((u) => u.replace(/\/+$/, "")),
  SUPER_ADMIN_EMAIL: text,
  SUPER_ADMIN_PASSWORD: text,
  ADMIN_EMAIL: text,
  ADMIN_PASSWORD: text,
  SAMPLE_WARD_ADMIN_EMAIL: text,
  SAMPLE_WARD_ADMIN_PASSWORD: text,
  MUNICIPALITY_NAME: z.preprocess(blank, z.string().default("Municipality")),
  SAMPLE_DATA: z.preprocess((v) => v === "true", z.boolean()),
  ROLE: z.preprocess(blank, z.enum(["all", "web", "worker"]).default("all")),
  SMS_PROVIDER: z.preprocess(blank, z.enum(["textbee", "sparrow", "twilio"]).optional()),
  TEXTBEE_API_KEY: text, TEXTBEE_URL: z.preprocess(blank, z.url().default("https://api.textbee.dev")).transform((u) => u.replace(/\/+$/, "")),
  VERIFY_PHONE: z.preprocess((v) => (blank(v) === undefined ? undefined : blank(v) === "true"), z.boolean().optional()),
  SPARROW_TOKEN: text, SPARROW_FROM: text,
  TWILIO_ACCOUNT_SID: text, TWILIO_AUTH_TOKEN: text, TWILIO_FROM: text,
  FIREBASE_SERVICE_ACCOUNT: text, FIREBASE_API_KEY: text, FIREBASE_APP_ID: text, FIREBASE_SENDER_ID: text,
  APK_PATH: text, APK_URL: text,
}).parse(process.env);

const twilio = env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM
  ? { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN, from: env.TWILIO_FROM } : null;
const sparrow = env.SPARROW_TOKEN && env.SPARROW_FROM ? { token: env.SPARROW_TOKEN, from: env.SPARROW_FROM } : null;

export interface ServiceAccount { project_id: string; client_email: string; private_key: string }
function firebase() {
  const raw = env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !env.FIREBASE_API_KEY || !env.FIREBASE_APP_ID || !env.FIREBASE_SENDER_ID) return null;
  const account = JSON.parse(raw.startsWith("{") ? raw : readFileSync(raw, "utf8")) as ServiceAccount;
  return {
    account,
    // These four are public: the app needs them to ask Firebase for its push address.
    client: { project_id: account.project_id, api_key: env.FIREBASE_API_KEY, app_id: env.FIREBASE_APP_ID, sender_id: env.FIREBASE_SENDER_ID },
  };
}

// A textbee key alone is enough: nobody has to name the provider as well.
const sms = env.TEXTBEE_API_KEY && (env.SMS_PROVIDER ?? "textbee") === "textbee" ? ({ kind: "textbee", key: env.TEXTBEE_API_KEY, url: env.TEXTBEE_URL } as const)
  : env.SMS_PROVIDER === "sparrow" && sparrow ? ({ kind: "sparrow", ...sparrow } as const)
  : env.SMS_PROVIDER === "twilio" && twilio ? ({ kind: "twilio", ...twilio } as const) : null;

const superEmail = env.SUPER_ADMIN_EMAIL ?? env.ADMIN_EMAIL;
const superPassword = env.SUPER_ADMIN_PASSWORD ?? env.ADMIN_PASSWORD;

export const config = {
  databaseUrl: env.DATABASE_URL,
  port: env.PORT,
  publicUrl: env.PUBLIC_URL,
  municipality: env.MUNICIPALITY_NAME,
  superAdmin: superEmail && superPassword ? { email: superEmail.toLowerCase(), password: superPassword } : null,
  sampleWardAdmin: env.SAMPLE_WARD_ADMIN_EMAIL && env.SAMPLE_WARD_ADMIN_PASSWORD
    ? { email: env.SAMPLE_WARD_ADMIN_EMAIL.toLowerCase(), password: env.SAMPLE_WARD_ADMIN_PASSWORD } : null,
  sampleData: env.SAMPLE_DATA,
  web: env.ROLE !== "worker",
  worker: env.ROLE !== "web",
  sms,
  // Must a new account prove its number with a code by SMS? Not through one phone, unless it is asked for: with that phone
  // off, or its free SMS used up, nobody could join. Without a code the ward office checks the person, as before.
  verifyPhone: !!sms && (env.VERIFY_PHONE ?? sms.kind !== "textbee"),
  // A call needs a public address, because Twilio asks this server what to say.
  call: twilio && env.PUBLIC_URL.startsWith("https://") ? twilio : null,
  firebase: firebase(),
  // When the app file is not on this server. On Render: the newest GitHub Release of the same repository.
  apkUrl: env.APK_URL ?? (process.env.RENDER_GIT_REPO_SLUG ? `https://github.com/${process.env.RENDER_GIT_REPO_SLUG}/releases/latest/download/suniyo.apk` : null),
  // Render and Cloudflare tunnels put the visitor's address in CF-Connecting-IP. Anywhere else a visitor could write that header themselves.
  cloudflare: onHost || env.PUBLIC_URL.endsWith(".trycloudflare.com"),
  // Looked up each time, so a new build of the app is offered without a restart.
  get apkPath() { return [env.APK_PATH, fileURLToPath(new URL("../../data/suniyo.apk", import.meta.url))].find((p) => p && existsSync(p)) ?? null; },
};
