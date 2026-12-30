-- Collections acknowledgment on municipality-to-ward supply dispatches, and persisted SMS forwarding kill-switch.

alter table supply_moves
  add column if not exists received_at timestamptz,
  add column if not exists received_by uuid references staff(id) on delete set null;

create index if not exists supply_moves_ward_out_idx
  on supply_moves (ward_id, at desc)
  where direction = 'out' and ward_id is not null;

create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references staff(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into app_settings (key, value)
values ('sms_enabled', 'true'::jsonb)
on conflict (key) do nothing;
