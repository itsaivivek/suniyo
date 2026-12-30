import { checkPassword, hashPassword } from "./auth.ts";
import { config } from "./config.ts";
import { sql } from "./db.ts";

// The municipality login follows SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD. It is written when these are new or changed,
// so a wrong value can be corrected there, and a password changed on the dashboard stays after a restart.
async function superAdminFromSettings() {
  const wanted = config.superAdmin;
  if (!wanted) return;
  if (wanted.password.length < 10) {
    console.warn('Super admin login not changed: SUPER_ADMIN_PASSWORD has fewer than 10 letters. In a .env file put quotes around a password with #, like SUPER_ADMIN_PASSWORD="...".');
    return;
  }
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(724002)`; // several servers can start together
    const [now] = await tx<{ id: string; email: string; settings_hash: string | null }[]>`
      select id, email, settings_hash from staff where role = 'super_admin' order by created_at limit 1`;
    if (now?.settings_hash && now.email === wanted.email && await checkPassword(wanted.password, now.settings_hash)) return;
    const [taken] = await tx<{ role: string }[]>`select role from staff where email = ${wanted.email} and role <> 'super_admin'`;
    if (taken) {
      console.warn(`Super admin login not changed: ${wanted.email} already belongs to a ward ${taken.role}. Choose another SUPER_ADMIN_EMAIL.`);
      return;
    }
    const hash = await hashPassword(wanted.password);
    if (now) {
      await tx`update staff set email = ${wanted.email}, password_hash = ${hash}, settings_hash = ${hash} where id = ${now.id}`;
      await tx`delete from staff_sessions where staff_id = ${now.id}`;
    } else {
      await tx`
        insert into staff (ward_id, name, email, password_hash, settings_hash, role)
        values (null, ${`${config.municipality} Super Admin`}, ${wanted.email}, ${hash}, ${hash}, 'super_admin')`;
    }
    console.log(`Municipality super admin ${now ? "updated" : "created"}: ${wanted.email}`);
  });
}

// Every start: the municipality login. First start only, if SAMPLE_DATA=true: a sample ward and people.
export async function firstStart() {
  await superAdminFromSettings();

  const [{ wardCount }] = await sql<{ wardCount: number }[]>`select count(*)::int as "wardCount" from wards`;
  if (wardCount || !config.sampleData) return;

  const sampleWardPass = config.sampleWardAdmin ? await hashPassword(config.sampleWardAdmin.password) : null;
  await sql.begin(async (tx) => {
    const [ward] = await tx<{ id: string }[]>`
      insert into wards (ward_number, municipality, name_ne, name_en, office_address, phone, lat, lng, status, contact_name, reviewed_at)
      values (1, ${config.municipality}, 'नमुना वडा १, कर्णाली किनार', 'Sample Ward 1, Karnali Riverside', 'Sample Ward Office, Ward 1', '084-000001', 28.545, 81.1, 'approved', 'Sample Ward Officer', now())
      returning id`;
    if (sampleWardPass && config.sampleWardAdmin) {
      await tx`
        insert into staff (ward_id, name, email, password_hash, role)
        values (${ward.id}, 'Sample Ward Admin', ${config.sampleWardAdmin.email}, ${sampleWardPass}, 'admin')`;
    }
    await tx`insert into contacts (ward_id, name_ne, name_en, phone, sort) values
      (${ward.id}, 'प्रहरी', 'Police', '100', 1), (${ward.id}, 'एम्बुलेन्स', 'Ambulance', '102', 2), (${ward.id}, 'दमकल', 'Fire', '101', 3)`;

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
    const people: [string, number, number, string[], string][] = [
      ["Sample Sita", 0, 5, ["child"], "verified"], ["Sample Hari", 0, 7, ["child", "elderly"], "verified"], ["Sample Gita", 0, 3, ["illness"], "unverified"],
      ["Sample Phulmati", 1, 6, ["disability", "elderly", "child"], "verified"], ["Sample Bir", 1, 2, ["elderly", "illness"], "unverified"], ["Sample Rupa", 1, 5, ["pregnant"], "pending"],
      ["Sample Dil", 2, 4, [], "unverified"], ["Sample Januka", 2, 6, ["child", "pregnant"], "verified"], ["Sample Gopal", 2, 2, ["elderly"], "unverified"],
      ["Sample Sunmaya", 3, 4, ["disability"], "verified"], ["Sample Khadga", 3, 3, [], "unverified"], ["Sample Maya", 3, 8, ["child"], "unverified"],
    ];
    for (const [i, [name, area, members, special, verification_status]] of people.entries()) {
      await tx`
        insert into people (ward_id, area_id, name, phone, members, special, sample, verification_status, source, id_type)
        values (${ward.id}, ${areas[area].id}, ${name}, ${`+97700000000${String(i + 1).padStart(2, "0")}`}, ${members}, ${special}, true, ${verification_status}, 'ward_office', ${verification_status === "unverified" ? null : "citizenship"})`;
    }
  });
}
