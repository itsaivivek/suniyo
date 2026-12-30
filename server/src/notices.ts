import { sql, type Sql } from "./db.ts";
import { announce } from "./live.ts";

export interface Words { title_ne: string; title_en: string; body_ne?: string; body_en?: string }

/** Tells one family what the ward did. The phone rings once, also when it had no network at that moment. */
export async function tellPerson(db: Sql, person_id: string, page: "help" | "profile", w: Words) {
  const [n] = await db<{ id: string }[]>`
    insert into notices (person_id, page, title_ne, title_en, body_ne, body_en)
    values (${person_id}, ${page}, ${w.title_ne}, ${w.title_en}, ${w.body_ne ?? ""}, ${w.body_en ?? ""}) returning id`;
  await announce({ type: "notice", id: n.id, person_id }, db);
}

/** The bell on the dashboard. ward_id null: the municipality. */
export async function tellStaff(db: Sql, ward_id: string | null, n: { level?: "info" | "warning" | "danger"; title_ne: string; title_en: string; body?: string; link: string }) {
  await db`insert into staff_notices (ward_id, level, title_ne, title_en, body, link)
    values (${ward_id}, ${n.level ?? "info"}, ${n.title_ne}, ${n.title_en}, ${n.body ?? ""}, ${n.link})`;
  await announce({ type: "bell", ward_id }, db);
}
export const bell = (ward_id: string | null) => sql`
  select id::text, level, title_ne, title_en, body, link, created_at, read_at from staff_notices
   where ward_id is not distinct from ${ward_id} order by staff_notices.id desc limit 40`;
export const readBell = (ward_id: string | null) => sql`
  update staff_notices set read_at = now() where ward_id is not distinct from ${ward_id} and read_at is null`;

export const ITEM_WORDS: Record<string, [ne: string, en: string]> = {
  rescue: ["उद्धार", "Rescue"], medical: ["उपचार", "Medical help"], food: ["खाना", "Food"], water: ["पिउने पानी", "Drinking water"], shelter: ["त्रिपाल", "Tarpaulin"], medicine: ["औषधि", "Medicine"],
};
