-- Where the family was when it asked for help: how exact, and when the phone measured it.
alter table help_requests add column accuracy double precision; -- metres
alter table help_requests add column place_at timestamptz;      -- empty when an older app did not say
