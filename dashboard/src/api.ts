export type Risk = "normal" | "watch" | "warning" | "danger";
export type Level = "info" | "watch" | "warning" | "danger";
export type Reach = "none" | "without_app" | "everyone";
export type Kind = "rescue" | "medical" | "food" | "water" | "shelter" | "medicine";
export type Special = "child" | "elderly" | "pregnant" | "disability" | "illness";
export type HelpStatus = "new" | "on_the_way" | "delivered" | "received" | "cancelled";
export type StaffRole = "super_admin" | "admin" | "officer";
export type WardStatus = "open" | "pending" | "approved" | "rejected" | "suspended";
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";
export type IdType = "citizenship" | "nid";
export type Audience = "without_app" | "verified_without_app" | "unverified" | "pending_verification" | "all_non_verified";

export interface Named { name_ne: string; name_en: string }
export interface Area extends Named { id: string; lat: number | null; lng: number | null; flood_risk: "low" | "medium" | "high" }
export interface WardInfo extends Named {
  id: string; ward_number: number | null; municipality: string; office_address: string;
  phone: string | null; lat: number; lng: number; rain_watch_mm: number; status: WardStatus;
}
export interface StaffNotice { id: string; level: "info" | "warning" | "danger"; title_ne: string; title_en: string; body: string; link: string; created_at: string; read_at: string | null }
export type Service = "rescue_team" | "medical_team" | "boat" | "food" | "water" | "shelter" | "medicine" | "blanket" | "equipment" | "road" | "other";
export type ServiceStatus = "new" | "accepted" | "sent" | "done" | "declined";
export interface ServiceRequest { id: string; kind: Service; qty: number | null; urgent: boolean; note: string; status: ServiceStatus; answer: string; asked_by: string | null; created_at: string; updated_at: string }
export interface WardServiceRequest extends ServiceRequest, Named { ward_id: string; ward_number: number | null; phone: string | null }
export type SupplyItem = "food" | "water" | "shelter" | "medicine" | "blanket" | "clothes" | "life_jacket" | "boat" | "hygiene";
export type PartnerKind = "red_cross" | "scout" | "security" | "ngo" | "government" | "private" | "other";
export interface Partner { id: string; name: string; kind: PartnerKind; contact: string; phone: string; totals: Record<string, number> }
export interface Supplies {
  store: { item: SupplyItem; left: number; came: number; went: number }[]; partners: Partner[];
  moves: { id: string; direction: "in" | "out"; item: SupplyItem; qty: number; note: string; at: string; received_at: string | null; received_by: string | null; partner: string | null; ward_number: number | null; ward_ne: string | null; ward_en: string | null; staff: string | null }[];
}
export interface CollectionItem {
  id: string; item: SupplyItem; qty: number; note: string; at: string;
  service_request_id: string | null; request_kind: Service | null;
  received_at: string | null; received_by: string | null;
  sender_municipality: string; sent_by: string | null; in_ward_stock: boolean;
}
export interface CollectionTotal { item: SupplyItem; total: number; pending: number; received: number }
export interface CollectionsData { municipality: string; totals: CollectionTotal[]; collections: CollectionItem[] }
export interface ReadyWard extends Named {
  id: string; ward_number: number | null; lat: number; lng: number; risk_level: Risk; risk: { reasons?: Reason[] }; forecast_at: string | null; rain_24h: number; rain_72h: number;
  flow: { day: string; flow: number }[] | null; shelter_room: number; members: number; special_homes: number;
}
export interface Readiness { wards: ReadyWard[]; stations: (Station & { wards: (number | null)[] })[]; checks: { key: string; done: boolean; note: string; updated_at: string | null }[] }
export interface WardProfile { chairperson?: string; secretary?: string; population?: number | null; households?: number | null; river?: string; risk_note?: string; shelter?: string; volunteers?: number | null }
export interface Place extends Named { id: number }
export interface Province extends Place { districts: (Place & { municipalities: (Place & { type: string; at: [number, number]; wards: number[] })[] })[] }
export interface SmsGateway { phone: string | null; last_seen: string | null; battery: number | null; online: boolean; left_today: number | null; left_month: number | null }
export interface SmsSettings { configured: boolean; enabled: boolean; active: boolean; updated_at: string | null; updated_by: string | null }
export interface Me {
  me: { id: string; name: string; email: string; role: StaffRole };
  ward: WardInfo | null;
  municipality: string;
  areas: Area[];
  connected: { sms: boolean; call: boolean; push: boolean };
  sms_settings: SmsSettings;
  public_url: string;
  app_ready: boolean;
}
export interface WardSummary extends Named {
  id: string; ward_number: number | null; municipality: string; phone: string | null; office_address: string;
  lat: number; lng: number; status: WardStatus; risk_level: Risk; profile: WardProfile;
  contact_name: string | null; contact_email: string | null; review_note: string | null;
  reviewed_at: string | null; created_at: string;
  staff_count: number; areas_count: number; people_count: number; members_count: number;
  verified_count: number; pending_people_count: number; app_users_count: number;
  verified_app_users_count: number; active_alerts_count: number; open_help_count: number;
}
export interface AdminOverview {
  municipality: string;
  wards: { total: number; pending: number; approved: number; rejected: number; suspended: number; open: number };
  people: {
    total: number; members: number; verified: number; pending_verification: number; rejected: number;
    with_app: number; verified_with_app: number; without_app: number;
  };
  activity: { active_alerts: number; open_help: number; urgent_help: number; campaigns: number; new_services: number };
  list: WardSummary[];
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
  acknowledged_at: string | null; messages: { from_ward: boolean; body: string; at: string }[]; tole: string;
  not_received: number; created_at: string; updated_at: string; organisation: string | null; name: string; phone: string; special: Special[]; members: number; area_ne: string | null; area_en: string | null;
}
export interface Organisation { id: string; name: string; stock: Partial<Record<Kind, number>> }
export interface Person {
  id: string; name: string; phone: string; phone_verified: boolean; members: number; special: Special[]; sample: boolean; area_id: string | null;
  area_ne: string | null; area_en: string | null; last_seen_at: string | null; with_app: boolean; created_at: string;
  verification_status: VerificationStatus; id_type: IdType | null; id_number: string | null;
  address_note: string; verification_note: string | null; verified_at: string | null;
  source: "app" | "web" | "ward_office"; has_front_doc: boolean; has_back_doc: boolean;
  email: string | null; tole: string; has_photo: boolean; household: { name: string; age: number | null; special: Special[] }[];
}
export interface CampaignStats {
  total: number; verified: number; pending_verification: number; unverified: number;
  with_app: number; verified_with_app: number; verified_without_app: number; without_app: number;
}
export interface Campaign {
  id: string; title: string; message_ne: string; message_en: string; audience: Audience; area_ids: string[] | null;
  has_voice: boolean; sms: boolean; call: boolean; created_at: string; sent_by: string | null;
  people: number; messages: Record<string, number> | null;
}
export interface CampaignRecipient {
  id: string; name: string; phone: string; members: number; sample: boolean; verification_status: VerificationStatus;
  area_ne: string | null; area_en: string | null; with_app: boolean; messages?: { sms?: string; call?: string } | null;
}
export interface PublicWard extends Named {
  id: string; ward_number: number | null; municipality: string; lat: number; lng: number;
  areas: (Named & { id: string })[];
}
export interface PublicConfig {
  municipality: string; municipality_id: number | null; verify_phone: boolean; app_ready: boolean; app_url: string; wards: PublicWard[];
}

export class ApiError extends Error {
  code: string;
  body: Record<string, unknown>;
  constructor(code: string, body: Record<string, unknown>) { super(code); this.code = code; this.body = body; }
}
async function request<T>(base: string, method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(`${base}${path}`, {
    method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    headers: body === undefined ? {} : { "Content-Type": raw ? "audio/wav" : "application/json" },
  });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(answer.code ?? "SERVER_ERROR", answer);
  return answer as T;
}
function client(base: string) {
  return {
    get: <T,>(path: string) => request<T>(base, "GET", path),
    post: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>(base, "POST", path, body),
    put: <T = { ok: true }>(path: string, body: unknown) => request<T>(base, "PUT", path, body),
    patch: <T = { ok: true }>(path: string, body: unknown) => request<T>(base, "PATCH", path, body),
    remove: <T = { ok: true }>(path: string) => request<T>(base, "DELETE", path),
  };
}
export const api = client("/api/ward");
export const adminApi = client("/api/admin");
export const publicApi = client("/api/public");
