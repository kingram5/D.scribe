-- Rollback for 035_gift_delivery.sql: drops the delivery columns. Any scheduled
-- gift emails still waiting in Resend are NOT cancelled by this; cancel them in
-- the Resend dashboard first (or with the app's Cancel button) if that matters.
alter table public.gift_codes
  drop column if exists buyer_copy_sent_at,
  drop column if exists buyer_copy_email_id,
  drop column if exists recipient_email,
  drop column if exists deliver_at,
  drop column if exists deliver_tz,
  drop column if exists delivery_email_id,
  drop column if exists delivery_status,
  drop column if exists delivery_sends,
  drop column if exists delivery_updated_at;
