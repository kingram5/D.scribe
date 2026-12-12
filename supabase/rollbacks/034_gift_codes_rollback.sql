-- Rollback for supabase/migrations/034_gift_codes.sql.
-- Kept outside supabase/migrations on purpose so it is never applied by accident.
--
-- Removes everything 034 creates, and every gift row in it (irreversible: sold
-- but unredeemed codes stop working, so refund those first). Ink and voice
-- characters already added to accounts by redeemed codes stay where they are.
-- Safe to re-run.

drop function if exists public.clawback_gift_payment(text);
drop function if exists public.redeem_gift_code(text, uuid);
drop table if exists public.gift_codes;
