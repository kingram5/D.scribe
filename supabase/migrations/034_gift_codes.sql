-- 034: Gift codes (Kyle 2026-12-12: "a way for people to buy it as a gift for
-- someone else... a one time redeemable code").
--
-- A giver pays once (guest Stripe Checkout, no D.Scribe account needed) and
-- gets a code. The recipient redeems it and the gift lands in the two
-- never-expiring "extra" buckets the top-up packs already use (023):
-- topup_ink and topup_tts_chars. No tier change, so nothing to expire and
-- nothing for a renewal, a dunning freeze or a cancellation to overwrite.
--
-- Additive only: one new table and two new functions, no change to existing
-- tables or functions. Safe to apply before the code ships (nothing reads the
-- table until the gift pages are live). Paste the whole file into the Supabase
-- SQL editor and run it once. Re-runnable: every statement is guarded.
-- Rollback: supabase/rollbacks/034_gift_codes_rollback.sql.

create table if not exists public.gift_codes (
  id uuid primary key default gen_random_uuid(),
  -- 12 Crockford base32 characters, stored without dashes (src/lib/gift-rules.ts).
  code text not null unique check (code ~ '^[0-9A-HJKMNP-TV-Z]{12}$'),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'redeemed', 'void', 'clawed_back')),
  stripe_session_id text unique,
  stripe_payment_intent text,
  amount_cents int,
  buyer_email text check (buyer_email is null or char_length(buyer_email) <= 320),
  from_name text check (from_name is null or char_length(from_name) <= 80),
  to_name text check (to_name is null or char_length(to_name) <= 80),
  message text check (message is null or char_length(message) <= 500),
  -- What the code grants, fixed when it is sold so a later price or allotment
  -- change never alters a gift already bought.
  grant_ink numeric not null check (grant_ink >= 0),
  grant_tts_chars int not null check (grant_tts_chars >= 0),
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  paid_at timestamptz,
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

-- Claim a paid code and add its grant to the redeemer's extra buckets, in one
-- transaction. The caller creates the ink_balances row first (ensureBalance).
-- Outcomes: redeemed | already_yours | used | unpaid | void | not_found.
create or replace function public.redeem_gift_code(p_code text, p_user_id uuid)
returns table (out_outcome text, out_ink numeric, out_tts_chars int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_gift public.gift_codes%rowtype;
begin
  select * into v_gift from public.gift_codes g where g.code = p_code for update;
  if not found then
    return query select 'not_found'::text, 0::numeric, 0;
    return;
  end if;

  if v_gift.status = 'redeemed' then
    return query select
      (case when v_gift.redeemed_by = p_user_id then 'already_yours' else 'used' end)::text,
      v_gift.grant_ink, v_gift.grant_tts_chars;
    return;
  end if;
  if v_gift.status = 'pending' then
    return query select 'unpaid'::text, 0::numeric, 0;
    return;
  end if;
  if v_gift.status <> 'paid' then
    return query select 'void'::text, 0::numeric, 0;
    return;
  end if;

  perform 1 from public.ink_balances b where b.user_id = p_user_id for update;
  if not found then
    raise exception 'Ink balance not initialized';
  end if;

  update public.ink_balances b
    set topup_ink = coalesce(b.topup_ink, 0) + v_gift.grant_ink,
        topup_tts_chars = coalesce(b.topup_tts_chars, 0) + v_gift.grant_tts_chars
    where b.user_id = p_user_id;

  update public.gift_codes g
    set status = 'redeemed', redeemed_by = p_user_id, redeemed_at = now()
    where g.id = v_gift.id;

  return query select 'redeemed'::text, v_gift.grant_ink, v_gift.grant_tts_chars;
end;
$$;

-- Refund or chargeback of a gift payment. An unredeemed code is voided; a
-- redeemed one has its grant taken back from the redeemer (floored at 0).
-- Returns: none (not a gift payment) | voided | clawed_back | already.
-- Anything but 'none' means the payment WAS a gift, so the webhook stops there
-- and never falls through to revoking the giver's own plan.
create or replace function public.clawback_gift_payment(p_payment_intent text)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_gift public.gift_codes%rowtype;
begin
  select * into v_gift from public.gift_codes g
    where g.stripe_payment_intent = p_payment_intent
    for update;
  if not found then
    return 'none';
  end if;

  if v_gift.status in ('pending', 'paid') then
    update public.gift_codes g set status = 'void' where g.id = v_gift.id;
    return 'voided';
  end if;

  if v_gift.status = 'redeemed' then
    update public.ink_balances b
      set topup_ink = greatest(0, coalesce(b.topup_ink, 0) - v_gift.grant_ink),
          topup_tts_chars = greatest(0, coalesce(b.topup_tts_chars, 0) - v_gift.grant_tts_chars)
      where b.user_id = v_gift.redeemed_by;
    update public.gift_codes g set status = 'clawed_back' where g.id = v_gift.id;
    return 'clawed_back';
  end if;

  return 'already';
end;
$$;

revoke execute on function public.redeem_gift_code(text, uuid) from public, anon, authenticated;
grant  execute on function public.redeem_gift_code(text, uuid) to service_role;
revoke execute on function public.clawback_gift_payment(text) from public, anon, authenticated;
grant  execute on function public.clawback_gift_payment(text) to service_role;
