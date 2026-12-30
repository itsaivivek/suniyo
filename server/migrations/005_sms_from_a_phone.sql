-- SMS can go out through a phone of the office (textbee). "handed": the phone has to send it, and it has not said yet that it did.
alter table messages drop constraint messages_status_check;
alter table messages add constraint messages_status_check check (status in
  ('queued','sending','handed','sent','answered','no_answer','failed','not_connected','sample','cancelled'));
alter table campaign_messages drop constraint campaign_messages_status_check;
alter table campaign_messages add constraint campaign_messages_status_check check (status in
  ('queued','sending','handed','sent','answered','no_answer','failed','not_connected','sample','cancelled'));
create index messages_handed on messages (updated_at) where status = 'handed';
create index campaign_messages_handed on campaign_messages (updated_at) where status = 'handed';
