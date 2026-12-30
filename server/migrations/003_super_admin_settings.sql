-- The super admin password that was last taken from the settings (.env), hashed. When the settings change, the login changes too.
alter table staff add column settings_hash text;
