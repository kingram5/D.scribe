-- 035: Gift card delivery by email (BMO 2026-12-20, Kyle tg 17182 / 17185 / 17195).
--
-- After paying, the giver can have D.scribe email the card to the person it's
-- for, right now or at a day and time they pick (Resend schedules it, up to 30
-- days ahead). They can change the time or cancel until it goes out. The giver
-- also gets a copy of the card by email once, when the payment lands.
--
-- Additive only: new nullable columns on public.gift_codes, nothing else. The
-- code ships first and keeps working without them (the email options stay
-- hidden until this is applied AND RESEND_API_KEY is set). Paste the whole file
-- into the Supabase SQL editor and run it once. Re-runnable.
-- Rollback: supabase/rollbacks/035_gift_delivery_rollback.sql.

alter table public.gift_codes
  -- The giver's own copy: set the moment one path (webhook or thanks page)
  -- claims the send, so the other path can't send a second one.
  add column if not exists buyer_copy_sent_at timestamptz,
  add column if not exists buyer_copy_email_id text,
  -- The email to the person the gift is for.
  add column if not exists recipient_email text
    check (recipient_email is null or char_length(recipient_email) <= 320),
  -- When it goes out; null = sent straight away.
  add column if not exists deliver_at timestamptz,
  -- The giver's time zone, only to show the time back to them the way they picked it.
  add column if not exists deliver_tz text
    check (deliver_tz is null or char_length(deliver_tz) <= 64),
  add column if not exists delivery_email_id text,
  add column if not exists delivery_status text
    check (delivery_status is null or delivery_status in ('scheduled', 'sent', 'cancelled')),
  -- Emails this gift has asked Resend to send to a recipient (capped in code).
  add column if not exists delivery_sends int default 0
    check (delivery_sends is null or delivery_sends between 0 and 20),
  add column if not exists delivery_updated_at timestamptz;
