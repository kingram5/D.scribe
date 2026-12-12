-- Rollback for supabase/migrations/034_gift_codes.sql.
-- Kept outside supabase/migrations on purpose so it is never applied by accident.
--
-- Removes everything 034 creates, and every gift row in it (irreversible: sold
-- but unredeemed codes stop working, so refund those first). Premium months
-- already started by redeemed codes are Stripe trial subscriptions and keep
-- running on their own; cancel them in Stripe if they must end too.
-- Safe to re-run.

drop function if exists public.clawback_gift_payment(text);
drop function if exists public.release_gift_claim(uuid, uuid);
drop function if exists public.finish_gift_redeem(uuid, uuid, text, text, text, timestamptz);
drop function if exists public.claim_gift_code(text, uuid);
drop function if exists public.redeem_gift_code(text, uuid);
drop table if exists public.gift_codes;
