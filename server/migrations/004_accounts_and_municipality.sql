-- Login for residents, every place in Nepal, and the municipality working with its wards.

-- ---------- places ----------
alter table wards
  add column municipality_id int,                 -- number in server/data/places.json
  add column profile jsonb not null default '{}'; -- what the ward told when it registered: chairperson, population, ...
-- "open": people live here and use the app, but the ward office has not joined yet.
alter table wards drop constraint wards_status_check;
alter table wards add constraint wards_status_check check (status in ('open','pending','approved','rejected','suspended'));
create unique index wards_place_unique on wards (municipality_id, ward_number) where municipality_id is not null and status <> 'rejected';
drop index wards_number_active_unique; -- names repeat in Nepal: only the same place is the same ward
create unique index wards_number_active_unique on wards (lower(municipality), ward_number)
  where ward_number is not null and municipality_id is null and status <> 'rejected';

-- ---------- residents ----------
alter table people
  add column email text check (email = lower(email)),
  add column password_hash text,
  add column history_since timestamptz,           -- a login shows what was asked for after this moment
  add column tole text not null default '',       -- typed, where the ward has no list of toles
  add column household jsonb not null default '[]',
  add column link_code_tries int not null default 0;
create unique index people_email_unique on people (email) where email is not null;
alter table devices add column since timestamptz;

create table person_photos (
  person_id uuid primary key references people(id) on delete cascade,
  jpeg bytea not null,
  updated_at timestamptz not null default now()
);

-- What the ward did for one family. Kept until the phone has shown it.
create table notices (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id) on delete cascade,
  page text not null default 'help' check (page in ('help','profile')),
  title_ne text not null, title_en text not null,
  body_ne text not null default '', body_en text not null default '',
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index on notices (person_id, created_at desc);

alter table help_requests add column acknowledged_at timestamptz; -- the ward has read it
create table help_messages (                      -- the family and the ward write to each other about one request
  id bigint generated always as identity primary key,
  help_id uuid not null references help_requests(id) on delete cascade,
  from_ward boolean not null,
  body text not null,
  at timestamptz not null default now()
);
create index on help_messages (help_id, id);

-- ---------- municipality and wards ----------
create table staff_notices (                      -- the bell. ward_id null = for the municipality
  id bigint generated always as identity primary key,
  ward_id uuid references wards(id) on delete cascade,
  level text not null default 'info' check (level in ('info','warning','danger')),
  title_ne text not null, title_en text not null,
  body text not null default '',
  link text not null default '/',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index on staff_notices (ward_id, id desc);

create table service_requests (                   -- a ward asks its municipality
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  kind text not null check (kind in ('rescue_team','medical_team','boat','food','water','shelter','medicine','blanket','equipment','road','other')),
  qty int check (qty between 1 and 100000),
  urgent boolean not null default false,
  note text not null default '',
  status text not null default 'new' check (status in ('new','accepted','sent','done','declined')),
  answer text not null default '',
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on service_requests (ward_id, created_at desc);

create table partners (                           -- Red Cross, scouts, army, companies
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null default 'other' check (kind in ('red_cross','scout','security','ngo','government','private','other')),
  contact text not null default '',
  phone text not null default ''
);
create table supply_moves (                       -- what came in and what went out. The store is the sum.
  id bigint generated always as identity primary key,
  direction text not null check (direction in ('in','out')),
  item text not null check (item in ('food','water','shelter','medicine','blanket','clothes','life_jacket','boat','hygiene')),
  qty int not null check (qty between 1 and 1000000),
  partner_id uuid references partners(id) on delete restrict,
  ward_id uuid references wards(id) on delete set null,
  service_request_id uuid references service_requests(id) on delete set null,
  note text not null default '',
  created_by uuid references staff(id) on delete set null,
  at timestamptz not null default now()
);
create index on supply_moves (at desc);
create table readiness (                          -- the list before the rain season, one tick for each thing
  key text primary key,
  done boolean not null default false,
  note text not null default '',
  updated_at timestamptz not null default now()
);
