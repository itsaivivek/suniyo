import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { config } from "./config.ts";

export const sql = postgres(config.databaseUrl, { max: 20, onnotice: () => {} });
export type Sql = postgres.Sql | postgres.TransactionSql;

// Runs every file in migrations/ once, in order. Safe when several servers start together.
export async function migrate() {
  const dir = new URL("../migrations/", import.meta.url);
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(724001)`;
    await tx`create table if not exists migrations (name text primary key, at timestamptz not null default now())`;
    const done = new Set((await tx<{ name: string }[]>`select name from migrations`).map((r) => r.name));
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await tx.unsafe(readFileSync(new URL(name, dir), "utf8"));
      await tx`insert into migrations (name) values (${name})`;
    }
  });
}

export async function audit(db: Sql, ward_id: string | null, staff_id: string | null, action: string, detail: object = {}) {
  await db`insert into audit_log (ward_id, staff_id, action, detail) values (${ward_id}, ${staff_id}, ${action}, ${db.json(detail as never)})`;
}
