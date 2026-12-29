-- Rollback for 037. Puts back the charge functions from 023 and 027. The
-- uncollected_ink column stays: it holds real cost history and nothing old reads it.
-- Take the 037 code off the site first, or its limits log errors on every call.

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

  if v_row.ink_balance + coalesce(v_row.topup_ink, 0) < v_ink_cost then
    raise exception 'Insufficient Ink balance';
  end if;

  v_from_monthly := least(v_row.ink_balance, v_ink_cost);
  v_from_topup := v_ink_cost - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_ink_cost
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens)
  values (p_user_id, p_project_id, p_operation, p_model, p_input_tokens, p_output_tokens);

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

  if v_row.ink_balance + coalesce(v_row.topup_ink, 0) < p_ink_cost then
    raise exception 'Insufficient Ink balance';
  end if;

  v_from_monthly := least(v_row.ink_balance, p_ink_cost);
  v_from_topup := p_ink_cost - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + p_ink_cost
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost)
  values (p_user_id, p_project_id, p_operation, p_model, 0, 0, p_ink_cost);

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
  if v_row.ink_balance + coalesce(v_row.topup_ink, 0) - v_other_reserved < v_cost then
    raise exception 'Insufficient Ink balance';
  end if;

  v_from_monthly := least(v_row.ink_balance, v_cost);
  v_from_topup := v_cost - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_cost
    where user_id = v_reservation.user_id
    returning ink_balance into v_new_balance;
  update ink_reservations set status = 'settled', settled_at = now() where id = p_reservation_id;
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost)
    values (v_reservation.user_id, p_project_id, p_operation, p_model,
      coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), p_flat_ink_cost);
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

  if v_row.ink_balance + coalesce(v_row.topup_ink, 0) < v_ink_cost then
    raise exception 'Insufficient Ink balance';
  end if;

  v_from_monthly := least(v_row.ink_balance, v_ink_cost);
  v_from_topup := v_ink_cost - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_ink_cost
    where user_id = p_user_id
    returning ink_balances.ink_balance into v_new_balance;

  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, billed_ink)
  values (p_user_id, p_project_id, p_operation, p_model, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
          coalesce(p_cache_read_tokens, 0), coalesce(p_cache_write_tokens, 0), v_ink_cost);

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
  if v_row.ink_balance + coalesce(v_row.topup_ink, 0) - v_other_reserved < v_cost then
    raise exception 'Insufficient Ink balance';
  end if;

  v_from_monthly := least(v_row.ink_balance, v_cost);
  v_from_topup := v_cost - v_from_monthly;

  update ink_balances
    set ink_balance = ink_balance - v_from_monthly,
        topup_ink = topup_ink - v_from_topup,
        lifetime_used = lifetime_used + v_cost
    where user_id = v_reservation.user_id
    returning ink_balance into v_new_balance;
  update ink_reservations set status = 'settled', settled_at = now() where id = p_reservation_id;
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost, cache_read_tokens, cache_write_tokens, billed_ink)
    values (v_reservation.user_id, p_project_id, p_operation, p_model,
      coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), p_flat_ink_cost,
      coalesce(p_cache_read_tokens, 0), coalesce(p_cache_write_tokens, 0), v_cost);
  return v_new_balance;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

drop function if exists check_daily_spend(uuid);
drop function if exists log_unbilled_ink(uuid, uuid, text, text, integer, integer);
drop function if exists claim_free_analysis(uuid, uuid, text, text, timestamptz);
drop function if exists finish_free_analysis(uuid, text, text, boolean);
drop function if exists claim_free_quote(uuid);
drop function if exists release_free_quote(uuid);
drop function if exists is_free_account(uuid);
drop table if exists free_uses;
delete from ink_meter_settings where key in ('daily_usd_free', 'daily_usd_paid', 'daily_usd_site');
