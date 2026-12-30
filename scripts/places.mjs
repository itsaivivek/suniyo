// Writes server/data/places.json: every province, district, municipality and ward of Nepal, with the middle of each.
// Source: BIPAD portal of the Government of Nepal, the same place the river levels come from. Run again only when borders change.
import { writeFileSync } from "node:fs";
async function all(name) {
  const res = await fetch(`https://bipadportal.gov.np/api/v1/${name}/?limit=8000`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return (await res.json()).results;
}
const [provinces, districts, municipalities, wards] = await Promise.all(["province", "district", "municipality", "ward"].map(all));
const at = (x) => (x.centroid?.coordinates ?? []).slice().reverse().map((n) => Math.round(n * 1e4) / 1e4);
const by = (a, b) => a.name_en.localeCompare(b.name_en);
const name = (x) => ({ id: x.id, name_ne: (x.title_ne || x.title).trim(), name_en: (x.title_en || x.title).trim() });
const out = provinces.sort((a, b) => a.id - b.id).map((p) => ({ ...name(p), districts: districts.filter((d) => d.province === p.id).map((d) => ({
  ...name(d), municipalities: municipalities.filter((m) => m.district === d.id && /Municipality|City/.test(m.type)).map((m) => ({
    ...name(m), type: m.type, at: at(m),
    wards: wards.filter((w) => w.municipality === m.id && /^\d+$/.test(w.title)).map((w) => [Number(w.title), ...at(w)]).sort((a, b) => a[0] - b[0])
      .filter((w, i, all) => w[0] !== all[i - 1]?.[0]), // some wards are listed twice
  })).sort(by) })).sort(by) }));
writeFileSync(new URL("../server/data/places.json", import.meta.url), JSON.stringify(out));
const m = out.flatMap((p) => p.districts).flatMap((d) => d.municipalities);
console.log({ provinces: out.length, districts: out.flatMap((p) => p.districts).length, municipalities: m.length, wards: m.reduce((n, x) => n + x.wards.length, 0), without_wards: m.filter((x) => !x.wards.length).map((x) => x.name_en), types: Object.fromEntries(Object.entries(Object.groupBy(m, (x) => x.type)).map(([k, v]) => [k, v.length])) });
