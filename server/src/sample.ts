import { hashPassword } from "./auth.ts";
import { config } from "./config.ts";
import { sql } from "./db.ts";

// First start only: a ward, its first login and, if SAMPLE_DATA=true, made-up places and people.
export async function firstStart() {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from staff`;
  if (n || !config.admin) return;
  const password_hash = await hashPassword(config.admin.password);
  await sql.begin(async (tx) => {
    const [ward] = await tx<{ id: string }[]>`
      insert into wards (name_ne, name_en, lat, lng) values ('नमुना वडा, कर्णाली किनार', 'Sample Ward, Karnali Riverside', 28.545, 81.1) returning id`;
    await tx`insert into staff (ward_id, name, email, password_hash, role) values (${ward.id}, 'Ward Admin', ${config.admin!.email}, ${password_hash}, 'admin')`;
    await tx`insert into contacts (ward_id, name_ne, name_en, phone, sort) values
      (${ward.id}, 'प्रहरी', 'Police', '100', 1), (${ward.id}, 'एम्बुलेन्स', 'Ambulance', '102', 2), (${ward.id}, 'दमकल', 'Fire', '101', 3)`;
    if (!config.sampleData) return;

    const areas = await tx<{ id: string }[]>`
      insert into areas (ward_id, name_ne, name_en, lat, lng, flood_risk) values
        (${ward.id}, 'नयाँ बस्ती', 'Naya Basti', 28.5630, 81.0960, 'low'), (${ward.id}, 'पुरानो घाट', 'Purano Ghat', 28.5480, 81.1120, 'high'),
        (${ward.id}, 'सिमल टोल', 'Simal Tole', 28.5355, 81.0840, 'medium'), (${ward.id}, 'बगर टोल', 'Bagar Tole', 28.5210, 81.1050, 'high') returning id`;
    await tx`insert into shelters (ward_id, name_ne, name_en, lat, lng, capacity) values
      (${ward.id}, 'नमुना माध्यमिक विद्यालय', 'Sample Secondary School', 28.5660, 81.0890, 400), (${ward.id}, 'नमुना सामुदायिक भवन', 'Sample Community Hall', 28.5385, 81.0790, 150)`;
    for (const [org, food, water, shelter, medicine] of [["Sample Ward Office", 40, 60, 12, 10], ["Sample Red Cross", 80, 50, 30, 25], ["Sample Relief NGO", 60, 40, 0, 0]] as const) {
      const [o] = await tx<{ id: string }[]>`insert into organisations (ward_id, name) values (${ward.id}, ${org}) returning id`;
      await tx`insert into stock (organisation_id, item, qty) values (${o.id}, 'food', ${food}), (${o.id}, 'water', ${water}), (${o.id}, 'shelter', ${shelter}), (${o.id}, 'medicine', ${medicine})`;
    }
    // +977 00... can never be a real number, and "sample" people are never sent an SMS or a call.
    const people: [string, number, number, string[]][] = [
      ["Sample Sita", 0, 5, ["child"]], ["Sample Hari", 0, 7, ["child", "elderly"]], ["Sample Gita", 0, 3, ["illness"]],
      ["Sample Phulmati", 1, 6, ["disability", "elderly", "child"]], ["Sample Bir", 1, 2, ["elderly", "illness"]], ["Sample Rupa", 1, 5, ["pregnant"]],
      ["Sample Dil", 2, 4, []], ["Sample Januka", 2, 6, ["child", "pregnant"]], ["Sample Gopal", 2, 2, ["elderly"]],
      ["Sample Sunmaya", 3, 4, ["disability"]], ["Sample Khadga", 3, 3, []], ["Sample Maya", 3, 8, ["child"]],
    ];
    for (const [i, [name, area, members, special]] of people.entries()) {
      await tx`insert into people (ward_id, area_id, name, phone, members, special, sample) values (${ward.id}, ${areas[area].id}, ${name}, ${`+97700000000${String(i + 1).padStart(2, "0")}`}, ${members}, ${special}, true)`;
    }
  });
  console.log(`First login created: ${config.admin.email} (password is ADMIN_PASSWORD in .env)`);
}
