-- Suniyo: early warning, alerts and help requests for a ward.

-- ---------- wards and the people who run them ----------
create table wards (
  id uuid primary key default gen_random_uuid(),
  name_ne text not null,
  name_en text not null,
  phone text,                                   -- ward office, shown in the app
  lat double precision not null,
  lng double precision not null,
  rain_watch_mm int not null default 100,       -- forecast rain in 24 h that is worth watching
  risk_level text not null default 'normal' check (risk_level in ('normal','watch','warning','danger')),
  risk jsonb not null default '{}',             -- reasons and numbers behind risk_level
  risk_at timestamptz,
  forecast jsonb,                               -- rain and river forecast, as last fetched
  forecast_at timestamptz,
  created_at timestamptz not null default now()
);

create table areas (                            -- tole or settlement
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  name_ne text not null,
  name_en text not null,
  lat double precision,
  lng double precision,
  flood_risk text not null default 'medium' check (flood_risk in ('low','medium','high'))
);
create index on areas (ward_id);

create table staff (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  name text not null,
  email text not null unique check (email = lower(email)),
  phone text,                                   -- gets an SMS when the flood risk rises
  password_hash text not null,
  role text not null default 'officer' check (role in ('admin','officer')),
  created_at timestamptz not null default now()
);
create table staff_sessions (
  token_hash bytea primary key,
  staff_id uuid not null references staff(id) on delete cascade,
  expires_at timestamptz not null
);

-- ---------- residents ----------
create table people (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  area_id uuid references areas(id) on delete set null,
  name text not null,
  phone text not null unique,                   -- +977...
  phone_verified boolean not null default false,
  members int not null default 1 check (members between 1 and 50),
  special text[] not null default '{}',         -- child, elderly, pregnant, disability, illness
  language text not null default 'ne' check (language in ('ne','en')),
  sample boolean not null default false,        -- made-up person: never gets a real SMS or call
  created_at timestamptz not null default now()
);
create index on people (ward_id, area_id);

create table devices (                          -- one installed app
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id) on delete cascade,
  token_hash bytea not null unique,
  push_token text,
  model text,
  app_version text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index on devices (person_id);

create table phone_codes (
  phone text primary key,
  code_hash bytea not null,
  tries int not null default 0,
  expires_at timestamptz not null
);

-- ---------- alerts ----------
create table voices (                           -- the officer's own voice, played in the app and in calls
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  wav bytea not null,
  created_at timestamptz not null default now()
);

create table alerts (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  level text not null check (level in ('info','watch','warning','danger')),
  practice boolean not null default false,
  title_ne text not null,
  title_en text not null default '',
  body_ne text not null,
  body_en text not null default '',
  area_ids uuid[],                              -- null = whole ward
  voice_id uuid references voices(id),
  sms text not null default 'none' check (sms in ('none','without_app','everyone')),
  call text not null default 'none' check (call in ('none','without_app','everyone')),
  escalate_minutes int check (escalate_minutes between 1 and 120),
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz
);
create index on alerts (ward_id, created_at desc);

create table recipients (                       -- who must hear one alert, and whether they did
  alert_id uuid not null references alerts(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  delivered_at timestamptz,                     -- the phone itself confirmed it
  seen_at timestamptz,                          -- the person opened it, or answered the call
  reply text check (reply in ('safe','need_help')),
  reply_at timestamptz,
  primary key (alert_id, person_id)
);
create index on recipients (person_id, alert_id);

create table messages (                         -- one SMS or one call to one person
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references alerts(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  channel text not null check (channel in ('sms','call')),
  status text not null default 'queued' check (status in
    ('queued','sending','sent','answered','no_answer','failed','not_connected','sample','cancelled')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (alert_id, person_id, channel)
);
create index messages_waiting on messages (alert_id, channel) where status = 'queued';

-- ---------- help and relief ----------
create table organisations (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  name text not null,
  unique (ward_id, name)
);
create table stock (
  organisation_id uuid not null references organisations(id) on delete cascade,
  item text not null check (item in ('food','water','shelter','medicine')),
  qty int not null default 0 check (qty >= 0),
  primary key (organisation_id, item)
);

create table help_requests (
  id uuid primary key,                          -- made on the phone, so sending twice counts once
  ward_id uuid not null references wards(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  alert_id uuid references alerts(id) on delete set null,
  kind text not null check (kind in ('rescue','medical','food','water','shelter','medicine')),
  people_count int not null default 1 check (people_count between 1 and 200),
  note text not null default '',
  lat double precision,
  lng double precision,
  status text not null default 'new' check (status in ('new','on_the_way','delivered','received','cancelled')),
  organisation_id uuid references organisations(id) on delete set null,
  qty int,
  handled_by text,
  not_received int not null default 0,          -- times the family said it did not arrive
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on help_requests (ward_id, status, created_at desc);
create index on help_requests (person_id, created_at desc);

-- ---------- before the flood: rivers and rain ----------
create table stations (
  id text primary key,                          -- river-187, rain-458 (BIPAD numbers)
  kind text not null check (kind in ('river','rain')),
  name text not null,
  basin text,
  lat double precision not null,
  lng double precision not null,
  warning_level double precision,
  danger_level double precision,
  value double precision,                       -- river: metres. rain: mm in the last 24 hours
  value_1h double precision,                    -- rain only
  official_status text,
  measured_at timestamptz,
  updated_at timestamptz not null default now()
);
create table ward_stations (
  ward_id uuid not null references wards(id) on delete cascade,
  station_id text not null references stations(id) on delete cascade,
  primary key (ward_id, station_id)
);
create table readings (
  station_id text not null references stations(id) on delete cascade,
  measured_at timestamptz not null,
  value double precision not null,
  primary key (station_id, measured_at)
);

-- ---------- safety information ----------
create table shelters (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  name_ne text not null,
  name_en text not null default '',
  lat double precision,
  lng double precision,
  capacity int
);
create table contacts (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  name_ne text not null,
  name_en text not null default '',
  phone text not null,
  sort int not null default 0
);

-- ---------- who did what ----------
create table audit_log (
  id bigint generated always as identity primary key,
  ward_id uuid not null,
  at timestamptz not null default now(),
  staff_id uuid,
  action text not null,
  detail jsonb not null default '{}'
);
create index on audit_log (ward_id, id desc);
