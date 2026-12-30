import { readFileSync } from "node:fs";
import { config } from "./config.ts";
import { sql, type Sql } from "./db.ts";
import { notFound } from "./errors.ts";

// Every province, district, municipality and ward of Nepal. Made by scripts/places.mjs.
interface Named { id: number; name_ne: string; name_en: string }
interface Municipality extends Named { type: string; at: [number, number]; wards: [number: number, lat: number, lng: number][] }
interface Province extends Named { districts: (Named & { municipalities: Municipality[] })[] }
const provinces = JSON.parse(readFileSync(new URL("../data/places.json", import.meta.url), "utf8")) as Province[];
const known = new Map(provinces.flatMap((p) => p.districts.flatMap((d) => d.municipalities.map((m) => [m.id, { province: p, district: d, municipality: m }] as const))));

/** For choosing in the app and on the website. The middles of the wards stay here. */
export const placesForChoosing = JSON.stringify(provinces.map((p) => ({ ...p, districts: p.districts.map((d) => ({ ...d,
  municipalities: d.municipalities.map(({ wards, ...m }) => ({ ...m, wards: wards.map((w) => w[0]) })) })) })));

export function placeOf(municipality_id: number, ward_number: number) {
  const place = known.get(municipality_id), ward = place?.municipality.wards.find((w) => w[0] === ward_number);
  return place && ward ? { ...place, ward_number, lat: ward[1], lng: ward[2] } : null;
}
/** The ward whose middle is nearest. A good first guess, the person can correct it. */
export function nearestPlace(lat: number, lng: number) {
  let best = { far: Infinity, id: 0, ward: 0 };
  for (const [id, { municipality }] of known) for (const [ward, a, b] of municipality.wards) {
    const far = (a - lat) ** 2 + ((b - lng) * 0.88) ** 2;
    if (far < best.far) best = { far, id, ward };
  }
  return best.far < 0.1 ? { ...placeNames(best.id)!, ward_number: best.ward } : null; // about 35 km: outside Nepal
}
export function placeNames(municipality_id: number | null) {
  const p = municipality_id === null ? undefined : known.get(municipality_id);
  const only = (x: Named) => ({ id: x.id, name_ne: x.name_ne, name_en: x.name_en });
  return p ? { province: only(p.province), district: only(p.district), municipality: only(p.municipality) } : null;
}

/** The ward somebody lives in. If its office has not joined yet, an "open" ward is made: rivers and rain still work there. */
export async function wardAt(db: Sql, municipality_id: number, ward_number: number): Promise<string> {
  const place = placeOf(municipality_id, ward_number);
  if (!place) throw notFound();
  const find = async () => (await db<{ id: string }[]>`select id from wards where municipality_id = ${municipality_id} and ward_number = ${ward_number} and status <> 'rejected'`)[0]?.id;
  const m = place.municipality;
  const here = await find();
  if (here) return here;
  const [made] = await db<{ id: string }[]>`
    insert into wards (municipality_id, ward_number, municipality, name_ne, name_en, lat, lng, status)
    values (${municipality_id}, ${ward_number}, ${m.name_en}, ${`${m.name_ne} वडा ${ward_number}`}, ${`${m.name_en} Ward ${ward_number}`}, ${place.lat}, ${place.lng}, 'open')
    on conflict do nothing returning id`;
  if (made) await db`insert into contacts (ward_id, name_ne, name_en, phone, sort) values
    (${made.id}, 'प्रहरी', 'Police', '100', 1), (${made.id}, 'एम्बुलेन्स', 'Ambulance', '102', 2), (${made.id}, 'दमकल', 'Fire', '101', 3), (${made.id}, 'विपद् सहायता', 'Disaster helpline', '1155', 4)`;
  return made?.id ?? (await find())!;
}

const plain = (s: string) => s.toLowerCase().replace(/\b(rural|sub-?metropolitan|metropolitan|municipality|city)\b/g, "").replace(/[^a-z\u0900-\u097f]/g, "");
/** Wards from before places existed only have a name and a position. The name decides, or else the nearest municipality. */
export async function placeOldWards() {
  const wards = await sql<{ id: string; municipality: string; ward_number: number | null; lat: number; lng: number }[]>`
    select id, municipality, ward_number, lat, lng from wards where municipality_id is null and ward_number is not null and status <> 'rejected'`;
  const all = [...known.values()].map((k) => k.municipality);
  const far = (m: Municipality, w: { lat: number; lng: number }) => (m.at[0] - w.lat) ** 2 + ((m.at[1] - w.lng) * 0.88) ** 2;
  for (const w of wards) {
    const nearest = [...all].sort((a, b) => far(a, w) - far(b, w));
    const m = nearest.find((x) => plain(x.name_en) === plain(w.municipality) || plain(x.name_ne) === plain(w.municipality)) ?? nearest[0];
    await sql`update wards set municipality_id = ${m.id} where id = ${w.id}
      and not exists (select 1 from wards x where x.municipality_id = ${m.id} and x.ward_number = ${w.ward_number} and x.status <> 'rejected')`;
  }
}
export const homeMunicipality = () => [...known.values()].find((k) => plain(k.municipality.name_en) === plain(config.municipality))?.municipality.id ?? null;
