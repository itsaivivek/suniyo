-- Municipality super admin, ward registration & verification, resident ID verification, and outreach campaigns.

-- ---------- wards: registration and municipality verification ----------
alter table wards
  add column ward_number int check (ward_number between 1 and 99),
  add column municipality text not null default '',
  add column office_address text not null default '',
  add column status text not null default 'approved' check (status in ('pending','approved','rejected','suspended')),
  add column contact_name text,
  add column contact_email text,
  add column review_note text,
  add column reviewed_by uuid references staff(id) on delete set null,
  add column reviewed_at timestamptz;

create unique index wards_number_active_unique
  on wards (lower(municipality), ward_number)
  where ward_number is not null and status <> 'rejected';
create index wards_status_idx on wards (status, created_at desc);

-- ---------- staff: add municipality super_admin (not bound to a single ward) ----------
alter table staff alter column ward_id drop not null;
alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check check (role in ('super_admin','admin','officer'));
alter table staff add constraint staff_ward_role_check check (
  (role = 'super_admin' and ward_id is null) or
  (role in ('admin','officer') and ward_id is not null)
);

alter table audit_log alter column ward_id drop not null;

-- ---------- residents: citizenship / NID verification ----------
alter table people
  add column verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending','verified','rejected')),
  add column id_type text check (id_type in ('citizenship','nid')),
  add column id_number text,
  add column address_note text not null default '',
  add column verified_by uuid references staff(id) on delete set null,
  add column verified_at timestamptz,
  add column verification_note text,
  add column consent_at timestamptz,
  add column source text not null default 'app' check (source in ('app','web','ward_office')),
  add column link_code_hash bytea;

create index people_ward_verification_idx on people (ward_id, verification_status);

create table identity_documents (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people(id) on delete cascade,
  ward_id uuid not null references wards(id) on delete cascade,
  side text not null check (side in ('front','back')),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes int not null check (size_bytes between 1 and 5242880),
  data bytea not null,
  created_at timestamptz not null default now(),
  unique (person_id, side)
);
create index identity_documents_ward_person_idx on identity_documents (ward_id, person_id);

-- Short-lived link tokens so the mobile app can open a browser page with native camera capture to upload ID docs.
create table verify_links (
  token_hash bytea primary key,
  person_id uuid not null references people(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index verify_links_person_idx on verify_links (person_id);

-- ---------- outreach campaigns (SMS and phone calls to get residents to install the app / verify) ----------
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  ward_id uuid not null references wards(id) on delete cascade,
  title text not null,
  message_ne text not null,
  message_en text not null default '',
  audience text not null check (audience in ('without_app','verified_without_app','unverified','pending_verification','all_non_verified')),
  area_ids uuid[],                              -- null = whole ward
  voice_id uuid references voices(id) on delete set null,
  sms boolean not null default true,
  call boolean not null default false,
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index campaigns_ward_created_idx on campaigns (ward_id, created_at desc);

create table campaign_messages (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  channel text not null check (channel in ('sms','call')),
  status text not null default 'queued' check (status in
    ('queued','sending','sent','answered','no_answer','failed','not_connected','sample','cancelled')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, person_id, channel)
);
create index campaign_messages_waiting on campaign_messages (campaign_id, channel) where status = 'queued';
