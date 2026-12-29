export type Risk = "normal" | "watch" | "warning" | "danger";
export type Level = "info" | "watch" | "warning" | "danger";
export type Reach = "none" | "without_app" | "everyone";
export type Kind = "rescue" | "medical" | "food" | "water" | "shelter" | "medicine";
export type Special = "child" | "elderly" | "pregnant" | "disability" | "illness";
export type HelpStatus = "new" | "on_the_way" | "delivered" | "received" | "cancelled";
export interface Named { name_ne: string; name_en: string }
export interface Area extends Named { id: string; lat: number | null; lng: number | null; flood_risk: "low" | "medium" | "high" }
export interface Me {
  me: { id: string; name: string; email: string; role: "admin" | "officer" };
  ward: Named & { id: string; phone: string | null; lat: number; lng: number; rain_watch_mm: number };
  areas: Area[]; connected: { sms: boolean; call: boolean; push: boolean }; public_url: string; app_ready: boolean;
}
export type Reason = { code: string; station?: string; value?: number; limit?: number; hours?: number; mm?: number; times?: number; day?: string };
export interface WardRisk {
  risk_level: Risk; risk: { reasons?: Reason[] }; risk_at: string | null; forecast_at: string | null;
  forecast: { rain: { time: string; mm: number }[]; river: { day: string; flow: number }[]; river_station: string | null } | null;
}
export interface Station {
  id: string; kind: "river" | "rain"; name: string; basin: string | null; lat: number; lng: number; warning_level: number | null; danger_level: number | null;
  value: number | null; value_1h: number | null; measured_at: string | null; old: boolean;
}
export interface Alert {
  id: string; level: Level; practice: boolean; title_ne: string; title_en: string; body_ne: string; body_en: string; area_ids: string[] | null; sms: Reach; call: Reach;
  escalate_minutes: number | null; has_voice: boolean; created_at: string; expires_at: string; cancelled_at: string | null; sent_by: string | null;
  people: number; delivered: number; seen: number; safe: number; need_help: number; messages: Record<string, number> | null;
}
export interface Reached {
  id: string; name: string; phone: string; members: number; special: Special[]; sample: boolean; area_ne: string | null; area_en: string | null; with_app: boolean;
  delivered_at: string | null; seen_at: string | null; reply: "safe" | "need_help" | null; reply_at: string | null; messages: { sms?: string; call?: string } | null;
}
export interface HelpRequest {
  id: string; kind: Kind; people_count: number; note: string; lat: number | null; lng: number | null; accuracy: number | null; place_at: string | null; status: HelpStatus; qty: number | null; handled_by: string | null;
  not_received: number; created_at: string; updated_at: string; organisation: string | null; name: string; phone: string; special: Special[]; members: number; area_ne: string | null; area_en: string | null;
}
export interface Organisation { id: string; name: string; stock: Partial<Record<Kind, number>> }
export interface Person {
  id: string; name: string; phone: string; phone_verified: boolean; members: number; special: Special[]; sample: boolean; area_id: string | null;
  area_ne: string | null; area_en: string | null; last_seen_at: string | null; with_app: boolean;
}

export class ApiError extends Error {
  code: string;
  body: Record<string, unknown>;
  constructor(code: string, body: Record<string, unknown>) { super(code); this.code = code; this.body = body; }
}
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(`/api/ward${path}`, {
    method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    headers: body === undefined ? {} : { "Content-Type": raw ? "audio/wav" : "application/json" },
  });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(answer.code ?? "SERVER_ERROR", answer);
  return answer as T;
}
export const api = {
  get: <T,>(path: string) => request<T>("GET", path),
  post: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  put: <T = { ok: true }>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T = { ok: true }>(path: string, body: unknown) => request<T>("PATCH", path, body),
  remove: <T = { ok: true }>(path: string) => request<T>("DELETE", path),
};
