-- Rollback for 038. Puts back check_daily_spend from 037 and drops the free
-- chapter. The on_house column stays: it marks real cost history and nothing
-- else reads it. The 038 code keeps working without this: it charges the wallet.
-- To only switch the offer off:
--   update ink_meter_settings set value = 0 where key = 'free_chapter_on';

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

drop function if exists free_chapter_status(uuid, text[]);
drop function if exists cover_free_chapter_audio(uuid, text, uuid, numeric, numeric, text[]);
drop function if exists finish_free_chapter_step(uuid, text, text, text, uuid, text, text, integer, integer);
drop function if exists claim_free_chapter_step(uuid, text, text, text[]);
drop function if exists open_free_chapter(uuid, text[]);
drop function if exists free_chapter_due(uuid, text[]);
drop function if exists free_chapter_site_open();
drop function if exists free_chapter_setting(text);
drop table if exists free_chapter_steps;
drop table if exists free_chapters;
delete from ink_meter_settings where key like 'free\_chapter\_%';
