-- 034: Gift codes (Kyle 2026-12-12: "a way for people to buy it as a gift for
-- someone else"; model fixed the same day: "a one time subscription code that
-- would last for 30 days and then whoever received the gift would just be on a
-- subscription that would need to be renewed at the end of that period").
--
-- A giver pays once (guest Stripe Checkout, no D.Scribe account needed) and
-- gets a code. Redeeming it starts 30 days of Premium as a real Stripe
-- subscription in a free trial with NO card on file (src/lib/gift-redeem.ts):
-- on day 30 Stripe cancels it unless the recipient added a card, and the
-- existing subscription.deleted handler drops them back to free. A recipient
-- already on a trial gets 30 more days; one already paying gets the gift as a
-- credit on their next bill. All Stripe work happens in server code; these
-- functions only keep the code's state honest.
--
-- States: pending (checkout open) -> paid -> claimed (Stripe step running for
-- one user) -> redeemed. A claim the Stripe step could not finish is released
-- back to paid. Refunds: pending/paid -> void; claimed/redeemed -> refunded_used
-- (the server code ends the gifted trial where it safely can).
--
-- Additive only: one new table and four new functions, no change to existing
-- tables or functions. Safe to apply before the code ships. Paste the whole
-- file into the Supabase SQL editor and run it once. Re-runnable.
-- Rollback: supabase/rollbacks/034_gift_codes_rollback.sql.

create table if not exists public.gift_codes (
  id uuid primary key default gen_random_uuid(),
  -- 12 Crockford base32 characters, stored without dashes (src/lib/gift-rules.ts).
  code text not null unique check (code ~ '^[0-9A-HJKMNP-TV-Z]{12}$'),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'claimed', 'redeemed', 'void', 'refunded_used')),
  stripe_session_id text unique,
  stripe_payment_intent text,
  amount_cents int,
  buyer_email text check (buyer_email is null or char_length(buyer_email) <= 320),
  from_name text check (from_name is null or char_length(from_name) <= 80),
  to_name text check (to_name is null or char_length(to_name) <= 80),
  message text check (message is null or char_length(message) <= 500),
  -- Days of Premium the code grants, fixed when it is sold.
  grant_days int not null default 30 check (grant_days between 1 and 366),
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  -- How the gift landed: trial (new 30-day trial), extended (added to a
  -- running trial) or credit (a credit on a paying subscriber's next bill).
  redeemed_kind text check (redeemed_kind is null or redeemed_kind in ('trial', 'extended', 'credit')),
  stripe_subscription_id text,
  stripe_balance_txn text,
  premium_until timestamptz,
  paid_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);

-- Service role only: no client policies. The browser never reads or writes a
-- gift row; every path goes through server code.
alter table public.gift_codes enable row level security;

create index if not exists gift_codes_payment_intent_idx
  on public.gift_codes (stripe_payment_intent)
  where stripe_payment_intent is not null;
create index if not exists gift_codes_redeemed_by_idx
  on public.gift_codes (redeemed_by)
  where redeemed_by is not null;

-- Claim a paid code for one user before the Stripe step. The same user may
-- claim again (a retry after a failed Stripe call resumes; Stripe calls carry
-- an idempotency key per gift). Outcomes:
-- claimed | already_yours | used | unpaid | void | not_found.
create or replace function public.claim_gift_code(p_code text, p_user_id uuid)
returns table (out_outcome text, out_gift_id uuid, out_grant_days int, out_amount_cents int, out_premium_until timestamptz, out_kind text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_gift public.gift_codes%rowtype;
begin
  select * into v_gift from public.gift_codes g where g.code = p_code for update;
  if not found then
    return query select 'not_found'::text, null::uuid, 0, 0, null::timestamptz, null::text;
    return;
  end if;

  if v_gift.status = 'redeemed' then
    return query select
      (case when v_gift.redeemed_by = p_user_id then 'already_yours' else 'used' end)::text,
      v_gift.id, v_gift.grant_days, coalesce(v_gift.amount_cents, 0), v_gift.premium_until, v_gift.redeemed_kind;
    return;
  end if;
  if v_gift.status = 'claimed' then
    return query select
      (case when v_gift.redeemed_by = p_user_id then 'claimed' else 'used' end)::text,
      v_gift.id, v_gift.grant_days, coalesce(v_gift.amount_cents, 0), null::timestamptz, null::text;
    return;
  end if;
  if v_gift.status = 'pending' then
    return query select 'unpaid'::text, v_gift.id, 0, 0, null::timestamptz, null::text;
    return;
  end if;
  if v_gift.status <> 'paid' then
    return query select 'void'::text, v_gift.id, 0, 0, null::timestamptz, null::text;
    return;
  end if;

  update public.gift_codes g
    set status = 'claimed', redeemed_by = p_user_id, redeemed_at = now()
    where g.id = v_gift.id;

  return query select 'claimed'::text, v_gift.id, v_gift.grant_days, coalesce(v_gift.amount_cents, 0), null::timestamptz, null::text;
end;
$$;

-- The Stripe step finished: record how the gift landed. Only the claiming
-- user's claimed row moves. Returns true when it did.
create or replace function public.finish_gift_redeem(
  p_gift_id uuid, p_user_id uuid, p_kind text,
  p_subscription_id text, p_balance_txn text, p_premium_until timestamptz)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.gift_codes g
    set status = 'redeemed', redeemed_kind = p_kind,
        stripe_subscription_id = p_subscription_id,
        stripe_balance_txn = p_balance_txn,
        premium_until = p_premium_until
    where g.id = p_gift_id and g.redeemed_by = p_user_id and g.status = 'claimed';
  return found;
end;
$$;

-- The Stripe step failed: give the code back so it can be redeemed again.
create or replace function public.release_gift_claim(p_gift_id uuid, p_user_id uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.gift_codes g
    set status = 'paid', redeemed_by = null, redeemed_at = null
    where g.id = p_gift_id and g.redeemed_by = p_user_id and g.status = 'claimed';
  return found;
end;
$$;

-- Refund or chargeback of a gift payment. Outcomes:
--   none           not a gift payment (the webhook carries on with other paths)
--   voided         unredeemed code, now dead
--   refunded_used  the code was claimed or redeemed; the caller gets the
--                  redeemer, kind and subscription so it can end the trial
--   already        this payment was handled before
-- Anything but 'none' means the payment WAS a gift, so the webhook stops there
-- and never falls through to revoking the giver's own plan.
create or replace function public.clawback_gift_payment(p_payment_intent text)
returns table (out_outcome text, out_user_id uuid, out_kind text, out_subscription_id text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_gift public.gift_codes%rowtype;
begin
  select * into v_gift from public.gift_codes g
    where g.stripe_payment_intent = p_payment_intent
    for update;
  if not found then
    return query select 'none'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if v_gift.status in ('pending', 'paid') then
    update public.gift_codes g set status = 'void', refunded_at = now() where g.id = v_gift.id;
    return query select 'voided'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if v_gift.status in ('claimed', 'redeemed') then
    update public.gift_codes g set status = 'refunded_used', refunded_at = now() where g.id = v_gift.id;
    return query select 'refunded_used'::text, v_gift.redeemed_by, v_gift.redeemed_kind, v_gift.stripe_subscription_id;
    return;
  end if;

  return query select 'already'::text, null::uuid, null::text, null::text;
end;
$$;

revoke execute on function public.claim_gift_code(text, uuid) from public, anon, authenticated;
grant  execute on function public.claim_gift_code(text, uuid) to service_role;
revoke execute on function public.finish_gift_redeem(uuid, uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant  execute on function public.finish_gift_redeem(uuid, uuid, text, text, text, timestamptz) to service_role;
revoke execute on function public.release_gift_claim(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.release_gift_claim(uuid, uuid) to service_role;
revoke execute on function public.clawback_gift_payment(text) from public, anon, authenticated;
grant  execute on function public.clawback_gift_payment(text) to service_role;
