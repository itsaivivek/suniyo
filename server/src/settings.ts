import { audit, sql } from "./db.ts";
import { config } from "./config.ts";
import { announce } from "./live.ts";

export interface SmsSettings {
  configured: boolean;
  enabled: boolean;
  active: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

/**
 * Single primary-key lookup so turning SMS OFF takes effect immediately across
 * every route and background worker process.
 */
export async function isSmsEnabled(): Promise<boolean> {
  const [row] = await sql<{ enabled: boolean }[]>`
    select (value = 'true'::jsonb) as enabled
      from app_settings
     where key = 'sms_enabled'`;
  return row ? row.enabled : true;
}

export async function getSmsSettings(): Promise<SmsSettings> {
  const [row] = await sql<{ enabled: boolean; updated_at: string | null; updated_by: string | null }[]>`
    select (a.value = 'true'::jsonb) as enabled,
           a.updated_at,
           s.name as updated_by
      from app_settings a
      left join staff s on s.id = a.updated_by
     where a.key = 'sms_enabled'`;
  const enabled = row ? row.enabled : true;
  const configured = !!config.sms;
  return {
    configured,
    enabled,
    active: configured && enabled,
    updated_at: row?.updated_at ?? null,
    updated_by: row?.updated_by ?? null,
  };
}

export async function setSmsEnabled(enabled: boolean, staff_id: string): Promise<SmsSettings> {
  await sql.begin(async (tx) => {
    await tx`
      insert into app_settings (key, value, updated_by, updated_at)
      values ('sms_enabled', ${tx.json(enabled as never)}, ${staff_id}, now())
      on conflict (key) do update
        set value = excluded.value,
            updated_by = excluded.updated_by,
            updated_at = now()`;
    await audit(tx, null, staff_id, enabled ? "sms_forwarding_enabled" : "sms_forwarding_disabled", { sms_enabled: enabled });
    await announce({ type: "settings" }, tx);
  });
  return getSmsSettings();
}
