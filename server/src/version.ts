import { readFileSync, statSync } from "node:fs";
import { z } from "zod";
import { config } from "./config.ts";

// The newest app a phone can download from here. scripts/build-apk.sh writes suniyo.json next to suniyo.apk, with the size
// of that very file. If the size does not fit, or one of the two is missing, no update is offered:
// a phone must never be sent to a file that is not there.
const Version = z.object({ code: z.number().int().positive(), version: z.string().max(20), notes_ne: z.string().max(300).default(""), notes_en: z.string().max(300).default(""), size: z.number().int().positive() });
export type Version = z.infer<typeof Version>;

const besides = (apk: string) => apk.replace(/\.apk$/, ".json");

export function localVersion(apk: string): Version | null {
  try {
    const v = Version.parse(JSON.parse(readFileSync(besides(apk), "utf8")));
    return v.size === statSync(apk).size ? v : null;
  } catch { return null; }
}

// Asked at most every 10 minutes, however many phones there are. If the other side has a problem, the last answer stays.
const KEEP_MS = 10 * 60_000;
const known = new Map<string, { until: number; answer: Promise<Version | null> }>();
export function remoteVersion(apk: string, now = Date.now()): Promise<Version | null> {
  const before = known.get(apk);
  if (before && now < before.until) return before.answer;
  const answer = ask(apk).catch((e) => { console.warn("App version:", (e as Error).message); return before?.answer ?? null; });
  known.set(apk, { until: now + KEEP_MS, answer });
  return answer;
}
async function ask(apk: string): Promise<Version | null> {
  if (!apk.endsWith(".apk")) return null;
  const get = async (url: string, method: string) => {
    const res = await fetch(url, { method, signal: AbortSignal.timeout(8000) });
    if (!res.ok && res.status !== 404) throw new Error(`answered ${res.status}`);
    return res;
  };
  const [about, file] = await Promise.all([get(besides(apk), "GET"), get(apk, "HEAD")]);
  if (!about.ok || !file.ok) return null;
  const v = Version.safeParse(await about.json().catch(() => null));
  return v.success && Number(file.headers.get("content-length")) === v.data.size ? v.data : null;
}

// The same order as the download page: an address first, then the file on this server.
export const latestVersion = async () => config.apkUrl ? remoteVersion(config.apkUrl) : config.apkPath ? localVersion(config.apkPath) : null;
