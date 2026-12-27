-- 037: Ink caps (Kyle 2026-12-27, "Build caps").
--
-- Three brakes on runaway spend:
--   1. A run that costs more than the wallet holds now takes what is left and
--      stops at zero. All five charge functions used to refuse that charge, so
--      the balance stayed put and the same work could be repeated for free.
--   2. A free account gets one analysis and two quote searches. A plan or an
--      Ink pack lifts both.
--   3. A dollar ceiling per person and for the whole site over any 24 hours,
--      counted on real vendor cost, including the part nobody paid for.
--
-- SAFE ORDER: run this BEFORE the code that uses it goes live. The current code
-- keeps working on top of it (same names, arguments, return types and grants).
-- Rollback: supabase/rollbacks/037_ink_caps_rollback.sql

-- The part of a run's cost the wallet could not cover. True cost of any row is
-- coalesce(billed_ink, flat_ink_cost, ink_cost) + uncollected_ink.
alter table ink_usage add column if not exists uncollected_ink numeric(10,4) not null default 0;
create index if not exists idx_ink_usage_created on ink_usage (created_at desc);

-- Change a limit with one update here, no release needed.
insert into ink_meter_settings (key, value, note) values
  ('daily_usd_free', 0.25, 'Most vendor dollars one free account can use in 24 hours. The whole 10-Ink trial is about $0.10.'),
  ('daily_usd_paid', 20,   'Most vendor dollars one paying account can use in 24 hours. A Publisher-Ready book is about $12.'),
  ('daily_usd_site', 50,   'Most vendor dollars everyone together can use in 24 hours. Past this, AI features pause for all.')
on conflict (key) do nothing;

-- ── 1. Charges stop at zero ─────────────────────────────────────────────────

create or replace function deduct_ink(
  p_user_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer
) returns numeric as $$
declare
  v_ink_cost numeric;
  v_row ink_balances%rowtype;
  v_new_balance numeric;
  v_charged numeric;   -- what the wallet could actually pay
  v_from_monthly numeric;
  v_from_topup numeric;
begin
  v_ink_cost := (p_input_tokens + p_output_tokens) / 1000.0 * model_ink_factor(p_model);

  select * into v_row from ink_balances where user_id = p_user_id for update;

  if not found then
    insert into ink_balances (user_id, ink_balance) values (p_user_id, 0)
    on conflict (user_id) do nothing;
    select * into v_row from ink_balances where user_id = p_user_id for update;
  end if;

  if v_row.tier <> 'free'
     and v_row.ink_period_start < now() - interval '30 days' then
    update ink_balances
      set ink_balance = tier_ink_allotment(v_row.tier),
          ink_period_start = now()
      where user_id = p_user_id;
    v_row.ink_balance := tier_ink_allotment(v_row.tier);
  end if;

  -- The vendor has already been paid. Take what is left instead of refusing the
  -- charge, which used to leave the balance whole and the work free to repeat.
  v_charged := least(v_ink_cost, greatest(v_row.ink_balance + coalesce(v_row.topup_ink, 0), 0));

  v_from_monthly := least(greatest(v_row.ink_balance, 0), v_charged);
  v_from_topup := v_charged - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_charged
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, billed_ink, uncollected_ink)
  values (p_user_id, p_project_id, p_operation, p_model, p_input_tokens, p_output_tokens, case when v_charged < v_ink_cost then v_charged end, v_ink_cost - v_charged);

  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function deduct_ink_flat(
  p_user_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_ink_cost numeric
) returns numeric as $$
declare
  v_row ink_balances%rowtype;
  v_new_balance numeric;
  v_charged numeric;   -- what the wallet could actually pay
  v_from_monthly numeric;
  v_from_topup numeric;
begin
  if p_ink_cost < 0 then
    raise exception 'Negative Ink cost';
  end if;

  select * into v_row from ink_balances where user_id = p_user_id for update;

  if not found then
    insert into ink_balances (user_id, ink_balance) values (p_user_id, 0)
    on conflict (user_id) do nothing;
    select * into v_row from ink_balances where user_id = p_user_id for update;
  end if;

  if v_row.tier <> 'free'
     and v_row.ink_period_start < now() - interval '30 days' then
    update ink_balances
      set ink_balance = tier_ink_allotment(v_row.tier),
          ink_period_start = now()
      where user_id = p_user_id;
    v_row.ink_balance := tier_ink_allotment(v_row.tier);
  end if;

  -- The vendor has already been paid. Take what is left instead of refusing the
  -- charge, which used to leave the balance whole and the work free to repeat.
  v_charged := least(p_ink_cost, greatest(v_row.ink_balance + coalesce(v_row.topup_ink, 0), 0));

  v_from_monthly := least(greatest(v_row.ink_balance, 0), v_charged);
  v_from_topup := v_charged - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_charged
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost, billed_ink, uncollected_ink)
  values (p_user_id, p_project_id, p_operation, p_model, 0, 0, p_ink_cost, case when v_charged < p_ink_cost then v_charged end, p_ink_cost - v_charged);

  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function settle_ink_reservation(
  p_reservation_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_flat_ink_cost numeric default null
) returns numeric as $$
declare
  v_row ink_balances%rowtype;
  v_reservation ink_reservations%rowtype;
  v_other_reserved numeric;
  v_cost numeric;
  v_new_balance numeric;
  v_charged numeric;   -- what the wallet could actually pay
  v_from_monthly numeric;
  v_from_topup numeric;
begin
  select * into v_reservation from ink_reservations where id = p_reservation_id for update;
  if not found or v_reservation.status <> 'active' or v_reservation.expires_at <= now() then
    raise exception 'Ink reservation is unavailable';
  end if;

  select * into v_row from ink_balances where user_id = v_reservation.user_id for update;
  select coalesce(sum(ink_amount), 0) into v_other_reserved
    from ink_reservations
    where user_id = v_reservation.user_id and id <> p_reservation_id
      and status = 'active' and expires_at > now();
  v_cost := coalesce(p_flat_ink_cost,
    (p_input_tokens + p_output_tokens) / 1000.0 * model_ink_factor(p_model));
  if v_cost < 0 then raise exception 'Negative Ink cost'; end if;
  -- The vendor has already been paid. Take what is left instead of refusing the
  -- charge, which used to leave the balance whole and the work free to repeat.
  v_charged := least(v_cost, greatest(v_row.ink_balance + coalesce(v_row.topup_ink, 0) - v_other_reserved, 0));

  v_from_monthly := least(greatest(v_row.ink_balance, 0), v_charged);
  v_from_topup := v_charged - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_charged
    where user_id = v_reservation.user_id
    returning ink_balance into v_new_balance;
  update ink_reservations set status = 'settled', settled_at = now() where id = p_reservation_id;
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost, billed_ink, uncollected_ink)
    values (v_reservation.user_id, p_project_id, p_operation, p_model,
      coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), p_flat_ink_cost, case when v_charged < v_cost then v_charged end, v_cost - v_charged);
  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function deduct_ink_v2(
  p_user_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cache_read_tokens integer default 0,
  p_cache_write_tokens integer default 0
) returns numeric as $$
declare
  v_ink_cost numeric;
  v_row ink_balances%rowtype;
  v_new_balance numeric;
  v_charged numeric;   -- what the wallet could actually pay
  v_from_monthly numeric;
  v_from_topup numeric;
begin
  v_ink_cost := ink_cost_v2(p_model, p_input_tokens, p_output_tokens, p_cache_read_tokens, p_cache_write_tokens);

  select * into v_row from ink_balances where user_id = p_user_id for update;

  if not found then
    insert into ink_balances (user_id, ink_balance) values (p_user_id, 0)
    on conflict (user_id) do nothing;
    select * into v_row from ink_balances where user_id = p_user_id for update;
  end if;

  if v_row.tier <> 'free'
     and v_row.ink_period_start < now() - interval '30 days' then
    update ink_balances
      set ink_balance = tier_ink_allotment(v_row.tier),
          ink_period_start = now()
      where user_id = p_user_id;
    v_row.ink_balance := tier_ink_allotment(v_row.tier);
  end if;

  -- The vendor has already been paid. Take what is left instead of refusing the
  -- charge, which used to leave the balance whole and the work free to repeat.
  v_charged := least(v_ink_cost, greatest(v_row.ink_balance + coalesce(v_row.topup_ink, 0), 0));

  v_from_monthly := least(greatest(v_row.ink_balance, 0), v_charged);
  v_from_topup := v_charged - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_charged
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, billed_ink, uncollected_ink)
  values (p_user_id, p_project_id, p_operation, p_model, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
          coalesce(p_cache_read_tokens, 0), coalesce(p_cache_write_tokens, 0), v_charged, v_ink_cost - v_charged);

  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function settle_ink_reservation_v2(
  p_reservation_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_flat_ink_cost numeric default null,
  p_cache_read_tokens integer default 0,
  p_cache_write_tokens integer default 0
) returns numeric as $$
declare
  v_row ink_balances%rowtype;
  v_reservation ink_reservations%rowtype;
  v_other_reserved numeric;
  v_cost numeric;
  v_new_balance numeric;
  v_charged numeric;   -- what the wallet could actually pay
  v_from_monthly numeric;
  v_from_topup numeric;
begin
  select * into v_reservation from ink_reservations where id = p_reservation_id for update;
  if not found or v_reservation.status <> 'active' or v_reservation.expires_at <= now() then
    raise exception 'Ink reservation is unavailable';
  end if;

  select * into v_row from ink_balances where user_id = v_reservation.user_id for update;
  select coalesce(sum(ink_amount), 0) into v_other_reserved
    from ink_reservations
    where user_id = v_reservation.user_id and id <> p_reservation_id
      and status = 'active' and expires_at > now();
  v_cost := coalesce(p_flat_ink_cost,
    ink_cost_v2(p_model, p_input_tokens, p_output_tokens, p_cache_read_tokens, p_cache_write_tokens));
  if v_cost < 0 then raise exception 'Negative Ink cost'; end if;
  -- The vendor has already been paid. Take what is left instead of refusing the
  -- charge, which used to leave the balance whole and the work free to repeat.
  v_charged := least(v_cost, greatest(v_row.ink_balance + coalesce(v_row.topup_ink, 0) - v_other_reserved, 0));

  v_from_monthly := least(greatest(v_row.ink_balance, 0), v_charged);
  v_from_topup := v_charged - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_charged
    where user_id = v_reservation.user_id
    returning ink_balance into v_new_balance;
  update ink_reservations set status = 'settled', settled_at = now() where id = p_reservation_id;
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost, cache_read_tokens, cache_write_tokens, billed_ink, uncollected_ink)
    values (v_reservation.user_id, p_project_id, p_operation, p_model,
      coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), p_flat_ink_cost,
      coalesce(p_cache_read_tokens, 0), coalesce(p_cache_write_tokens, 0), v_charged, v_cost - v_charged);
  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- ── 2. What a free account has used ─────────────────────────────────────────
-- kind 'analysis' : the one analysis, tied to the book it was started on.
--                   closed_at is set when its voice step finishes.
-- kind 'chunk'    : one part of one recording, read once.
-- kind 'voice' / 'mind_map' : the closing steps of that analysis.
-- kind 'quote'    : quote searches, counted in attempts.
create table if not exists free_uses (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('analysis', 'chunk', 'voice', 'mind_map', 'quote')),
  ref text not null default '',
  project_id uuid,
  attempts integer not null default 0,
  done boolean not null default false,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);
alter table free_uses enable row level security; -- service role only

-- Free = on the free tier and never bought an Ink or voice pack.
create or replace function is_free_account(p_user_id uuid) returns boolean as $$
  select coalesce((select b.tier = 'free' from ink_balances b where b.user_id = p_user_id), true)
     and not exists (select 1 from topup_purchases t where t.user_id = p_user_id and t.status = 'granted');
$$ language sql stable security definer set search_path = public, pg_temp;

-- May this account run this step of an analysis?
--   'ok'    go ahead
--   'skip'  already read (or unreadable three times): move on, no vendor call
--   'limit' this would be a second analysis
-- One analysis is many requests: one per part of each recording, then the voice
-- step. Stopping halfway and coming back, and retrying a failed part, are all
-- the same analysis. A recording added after it finished is a new one.
create or replace function claim_free_analysis(
  p_user_id uuid,
  p_project_id uuid,
  p_step text,
  p_ref text,
  p_recorded_at timestamptz default null
) returns text as $$
declare
  v_analysis free_uses%rowtype;
  v_step free_uses%rowtype;
begin
  if p_step not in ('chunk', 'voice', 'mind_map') then raise exception 'Unknown analysis step'; end if;
  if not is_free_account(p_user_id) then return 'ok'; end if;
  -- One claim at a time per account, so parallel requests cannot both slip in.
  perform pg_advisory_xact_lock(37, hashtext(p_user_id::text));

  select * into v_analysis from free_uses where user_id = p_user_id and kind = 'analysis';
  if not found then
    insert into free_uses (user_id, kind, project_id) values (p_user_id, 'analysis', p_project_id)
      returning * into v_analysis;
  elsif v_analysis.project_id is distinct from p_project_id then
    return 'limit';
  end if;

  select * into v_step from free_uses where user_id = p_user_id and kind = p_step and ref = p_ref;
  if found and ((p_step = 'chunk' and v_step.done) or v_step.attempts >= 3) then return 'skip'; end if;

  if p_step = 'chunk' and v_analysis.closed_at is not null and p_recorded_at > v_analysis.closed_at then
    return 'limit';
  end if;

  insert into free_uses (user_id, kind, ref, project_id, attempts) values (p_user_id, p_step, p_ref, p_project_id, 1)
    on conflict (user_id, kind, ref) do update set attempts = free_uses.attempts + 1;
  return 'ok';
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- p_ok: the step worked. Not ok: the vendor call never happened, so the try is
-- handed back. A reply that came back unreadable reports neither: it was paid
-- for, so it stays counted as a try.
create or replace function finish_free_analysis(p_user_id uuid, p_step text, p_ref text, p_ok boolean) returns void as $$
begin
  perform pg_advisory_xact_lock(37, hashtext(p_user_id::text));
  if p_ok then
    update free_uses set done = true where user_id = p_user_id and kind = p_step and ref = p_ref;
    if p_step = 'voice' then
      update free_uses set closed_at = now()
        where user_id = p_user_id and kind = 'analysis' and closed_at is null;
    end if;
  else
    update free_uses set attempts = greatest(attempts - 1, 0)
      where user_id = p_user_id and kind = p_step and ref = p_ref;
    -- Nothing was ever read: free the analysis for another book.
    delete from free_uses a where a.user_id = p_user_id and a.kind = 'analysis'
      and not exists (select 1 from free_uses s where s.user_id = p_user_id
        and s.kind in ('chunk', 'voice', 'mind_map') and s.attempts > 0);
  end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function claim_free_quote(p_user_id uuid) returns boolean as $$
declare v_id uuid;
begin
  if not is_free_account(p_user_id) then return true; end if;
  insert into free_uses (user_id, kind, attempts) values (p_user_id, 'quote', 1)
    on conflict (user_id, kind, ref) do update set attempts = free_uses.attempts + 1
      where free_uses.attempts < 2
    returning user_id into v_id;
  return v_id is not null;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create or replace function release_free_quote(p_user_id uuid) returns void as $$
begin
  if not is_free_account(p_user_id) then return; end if;
  update free_uses set attempts = greatest(attempts - 1, 0) where user_id = p_user_id and kind = 'quote';
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- ── 3. Daily ceilings ───────────────────────────────────────────────────────
-- Real cost of work we chose not to charge for (an unreadable reply). Logged at
-- 0 Ink so the ceilings still see the money.
create or replace function log_unbilled_ink(
  p_user_id uuid,
  p_project_id uuid,
  p_operation text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer
) returns void as $$
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, billed_ink, uncollected_ink)
  values (p_user_id, p_project_id, p_operation, p_model, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
          0, ink_cost_v2(p_model, p_input_tokens, p_output_tokens, 0, 0));
$$ language sql security definer set search_path = public, pg_temp;

-- Is there room left in the last 24 hours? out_scope says which ceiling is full.
create or replace function check_daily_spend(p_user_id uuid)
returns table (out_allowed boolean, out_scope text, out_user_usd numeric, out_site_usd numeric) as $$
declare
  v_rate numeric;
  v_user_cap numeric;
  v_site_cap numeric;
  v_user numeric;
  v_site numeric;
begin
  select value into v_rate from ink_meter_settings where key = 'ink_per_vendor_dollar';
  select value into v_user_cap from ink_meter_settings
    where key = case when is_free_account(p_user_id) then 'daily_usd_free' else 'daily_usd_paid' end;
  select value into v_site_cap from ink_meter_settings where key = 'daily_usd_site';

  select coalesce(sum(u.cost) filter (where u.user_id = p_user_id), 0), coalesce(sum(u.cost), 0)
    into v_user, v_site
    from (select i.user_id, coalesce(i.billed_ink, i.flat_ink_cost, i.ink_cost, 0) + i.uncollected_ink as cost
            from ink_usage i where i.created_at > now() - interval '24 hours') u;
  v_user := v_user / coalesce(v_rate, 102);
  v_site := v_site / coalesce(v_rate, 102);

  -- A missing setting means no ceiling, never a ceiling of zero.
  return query select
    not (coalesce(v_user >= v_user_cap, false) or coalesce(v_site >= v_site_cap, false)),
    case when v_site >= v_site_cap then 'site' when v_user >= v_user_cap then 'user' end,
    round(v_user, 4), round(v_site, 4);
end;
$$ language plpgsql stable security definer set search_path = public, pg_temp;

-- ── Server only ─────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'deduct_ink(uuid, uuid, text, text, integer, integer)',
    'deduct_ink_flat(uuid, uuid, text, text, numeric)',
    'settle_ink_reservation(uuid, uuid, text, text, integer, integer, numeric)',
    'deduct_ink_v2(uuid, uuid, text, text, integer, integer, integer, integer)',
    'settle_ink_reservation_v2(uuid, uuid, text, text, integer, integer, numeric, integer, integer)',
    'is_free_account(uuid)',
    'claim_free_analysis(uuid, uuid, text, text, timestamptz)',
    'finish_free_analysis(uuid, text, text, boolean)',
    'claim_free_quote(uuid)',
    'release_free_quote(uuid)',
    'log_unbilled_ink(uuid, uuid, text, text, integer, integer)',
    'check_daily_spend(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
