-- 038: The first chapter is free (Kyle 2026-12-28, "build free chapter").
--
-- A new account gets, once: 30 minutes of audio written out, that talk read,
-- one outline and one chapter. Covered work never touches the wallet, so it
-- cannot use up free, bought or gifted Ink. Its real cost is still logged.
--
-- What bounds the spend per account (all in ink_meter_settings):
--   free_chapter_audio_minutes  minutes of audio covered
--   free_chapter_ink            the most covered work can ever cost, retries
--                               included. The dearest a step can run to is held
--                               before it starts, so parallel requests cannot
--                               slip past it.
-- And across the site: free_chapter_usd_site, in any 24 hours. Past it new
-- covered work falls back to the wallet; nothing breaks.
--
-- SAFE ORDER: 037 first, then this, then the code. Without this migration the
-- code charges the wallet as before.
-- Rollback: supabase/rollbacks/038_free_chapter_rollback.sql

insert into ink_meter_settings (key, value, note) values
  ('free_chapter_on',            1,  '1 = new accounts get their first chapter free. 0 = off at once, everything runs on Ink.'),
  ('free_chapter_audio_minutes', 30, 'Minutes of audio the free first chapter covers. The rest of a longer talk runs on Ink.'),
  ('free_chapter_ink',           60, 'Most the free first chapter can ever cost us per account, in Ink (102 = $1).'),
  ('free_chapter_usd_site',      15, 'Most vendor dollars all free first chapters together can use in 24 hours.')
on conflict (key) do nothing;

-- Marks work that was on us, so it stays out of the person's daily ceiling
-- (it has its own) and in the site's.
alter table ink_usage add column if not exists on_house boolean not null default false;

-- One row per account that ever asked. 'closed' = was never due one.
create table if not exists free_chapters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('open', 'closed')),
  audio_minutes numeric not null default 0,
  created_at timestamptz not null default now()
);
alter table free_chapters enable row level security; -- service role only

create table if not exists free_chapter_steps (
  user_id uuid not null references auth.users(id) on delete cascade,
  step text not null check (step in ('audio', 'read', 'voice', 'outline', 'chapter')),
  ref text not null default '',
  attempts integer not null default 0,
  done boolean not null default false,
  running_since timestamptz,          -- set while a request is working on it
  held numeric not null default 0,    -- the most that request can cost
  spent numeric not null default 0,   -- what finished tries really cost, in Ink
  primary key (user_id, step, ref)
);
alter table free_chapter_steps enable row level security; -- service role only

create or replace function free_chapter_setting(p_key text) returns numeric as $$
  select coalesce((select value from ink_meter_settings where key = p_key), 0);
$$ language sql stable security definer set search_path = public, pg_temp;

-- Is there room left in the site's daily budget for free first chapters?
create or replace function free_chapter_site_open() returns boolean as $$
  select coalesce(sum(u.uncollected_ink), 0) / coalesce(nullif(free_chapter_setting('ink_per_vendor_dollar'), 0), 102)
       < free_chapter_setting('free_chapter_usd_site')
    from ink_usage u where u.on_house and u.created_at > now() - interval '24 hours';
$$ language sql stable security definer set search_path = public, pg_temp;

-- Has this account a free chapter coming? One that was opened stays open when
-- they buy Ink or a plan halfway, so finishing it never eats what they paid for.
-- Null hashes = the email could not be checked, so not now.
create or replace function free_chapter_due(p_user_id uuid, p_email_hashes text[]) returns boolean as $$
  select free_chapter_setting('free_chapter_on') = 1 and coalesce(
    (select f.status = 'open' from free_chapters f where f.user_id = p_user_id),
    p_email_hashes is not null
      and not exists (select 1 from deleted_account_emails d where d.email_hash = any(p_email_hashes))
      and coalesce((select b.tier = 'free' from ink_balances b where b.user_id = p_user_id), true));
$$ language sql stable security definer set search_path = public, pg_temp;

-- Take the account's row, making it on first use. Call inside the account lock.
create or replace function open_free_chapter(p_user_id uuid, p_email_hashes text[]) returns boolean as $$
declare
  v_due boolean := free_chapter_due(p_user_id, p_email_hashes);
begin
  if p_email_hashes is not null and free_chapter_setting('free_chapter_on') = 1 then
    insert into free_chapters (user_id, status) values (p_user_id, case when v_due then 'open' else 'closed' end)
      on conflict (user_id) do nothing;
  end if;
  return v_due;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- May this step run on us?
--   'yes'  held: run it, then call finish_free_chapter_step
--   'busy' the same step is running right now (another tab): do not run it
--   'no'   use the wallet
create or replace function claim_free_chapter_step(
  p_user_id uuid, p_step text, p_ref text, p_email_hashes text[] default null
) returns text as $$
declare
  v_most numeric;   -- the dearest one run can be, in Ink
  v_items integer;  -- how many different ones are covered
  v_row free_chapter_steps%rowtype;
begin
  -- From each call's token limits at 102 Ink a dollar, rounded up: what comes back is
  -- capped by the route, what goes in by MOST_INPUT in src/lib/free-chapter.ts. An
  -- outline can be two calls.
  if p_step = 'read' then v_most := 4; v_items := 4;
  elsif p_step = 'voice' then v_most := 3; v_items := 1;
  elsif p_step = 'outline' then v_most := 30; v_items := 1;
  elsif p_step = 'chapter' then v_most := 24; v_items := 1;
  else raise exception 'Unknown free chapter step'; end if;

  perform pg_advisory_xact_lock(38, hashtext(p_user_id::text));
  if not open_free_chapter(p_user_id, p_email_hashes) then return 'no'; end if;

  select * into v_row from free_chapter_steps where user_id = p_user_id and step = p_step and ref = p_ref;
  if found then
    -- A request cannot live longer than five minutes; past that it died.
    if v_row.running_since > now() - interval '6 minutes' then return 'busy'; end if;
    if v_row.done then return 'no'; end if;
  end if;

  -- Finished ones and ones being worked on now use up the places; a failed one does not.
  if (select count(*) from free_chapter_steps s where s.user_id = p_user_id and s.step = p_step and s.ref <> p_ref
        and (s.done or s.running_since > now() - interval '6 minutes')) >= v_items then return 'no'; end if;
  if (select coalesce(sum(s.attempts), 0) from free_chapter_steps s
        where s.user_id = p_user_id and s.step = p_step) >= v_items * 2 then return 'no'; end if;
  if (select coalesce(sum(s.held + s.spent), 0) from free_chapter_steps s where s.user_id = p_user_id) + v_most
       > free_chapter_setting('free_chapter_ink') then return 'no'; end if;
  if not free_chapter_site_open() then return 'no'; end if;
  if exists (select 1 from check_daily_spend(p_user_id) c where c.out_scope = 'site') then return 'no'; end if;

  insert into free_chapter_steps (user_id, step, ref, attempts, running_since, held)
    values (p_user_id, p_step, p_ref, 1, now(), v_most)
    on conflict (user_id, step, ref) do update
      -- A try that died without reporting back keeps its hold as spent.
      set attempts = free_chapter_steps.attempts + 1, running_since = now(),
          spent = free_chapter_steps.spent + free_chapter_steps.held, held = v_most;
  return 'yes';
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- p_outcome: 'done' it worked · 'failed' we paid and it did not work (the try
-- stays used) · 'unused' the vendor was never reached (the try goes back).
create or replace function finish_free_chapter_step(
  p_user_id uuid, p_step text, p_ref text, p_outcome text,
  p_project_id uuid default null, p_operation text default null, p_model text default null,
  p_input_tokens integer default 0, p_output_tokens integer default 0
) returns void as $$
declare
  v_cost numeric := 0;
begin
  if p_outcome not in ('done', 'failed', 'unused') then raise exception 'Unknown outcome'; end if;
  perform pg_advisory_xact_lock(38, hashtext(p_user_id::text));
  if p_outcome <> 'unused' then
    v_cost := ink_cost_v2(p_model, p_input_tokens, p_output_tokens, 0, 0);
    insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, billed_ink, uncollected_ink, on_house)
    values (p_user_id, p_project_id, p_operation, p_model, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), 0, v_cost, true);
  end if;
  update free_chapter_steps set
      attempts = attempts - case when p_outcome = 'unused' then 1 else 0 end,
      done = done or p_outcome = 'done',
      running_since = null, held = 0, spent = spent + v_cost
    where user_id = p_user_id and step = p_step and ref = p_ref and running_since is not null;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Cover what is left of the free minutes for a recording that was just written
-- out. Returns the minutes covered; the caller charges the wallet for the rest.
-- Asking twice about one recording covers it once.
create or replace function cover_free_chapter_audio(
  p_user_id uuid, p_ref text, p_project_id uuid, p_minutes numeric, p_ink_per_minute numeric, p_email_hashes text[] default null
) returns numeric as $$
declare
  v_used numeric;
  v_cover numeric;
  v_ink numeric;
  v_new integer;
begin
  perform pg_advisory_xact_lock(38, hashtext(p_user_id::text));
  if not open_free_chapter(p_user_id, p_email_hashes) then return 0; end if;
  select audio_minutes into v_used from free_chapters where user_id = p_user_id;
  v_cover := least(greatest(p_minutes, 0), greatest(free_chapter_setting('free_chapter_audio_minutes') - v_used, 0));
  if v_cover <= 0 then return 0; end if;
  v_ink := v_cover * p_ink_per_minute;
  if (select coalesce(sum(s.held + s.spent), 0) from free_chapter_steps s where s.user_id = p_user_id) + v_ink
       > free_chapter_setting('free_chapter_ink') then return 0; end if;

  insert into free_chapter_steps (user_id, step, ref, attempts, done, spent) values (p_user_id, 'audio', p_ref, 1, true, v_ink)
    on conflict (user_id, step, ref) do nothing;
  get diagnostics v_new = row_count;
  if v_new = 0 then return 0; end if;
  update free_chapters set audio_minutes = audio_minutes + v_cover where user_id = p_user_id;
  insert into ink_usage (user_id, project_id, operation, model, input_tokens, output_tokens, flat_ink_cost, billed_ink, uncollected_ink, on_house)
  values (p_user_id, p_project_id, 'transcribe', 'deepgram', 0, 0, v_ink, 0, v_ink, true);
  return v_cover;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- For the screens: is it on, and what is left of it. Changes nothing. A chapter
-- a claim would refuse is never shown as free, so nobody is told "free" and charged.
create or replace function free_chapter_status(p_user_id uuid, p_email_hashes text[] default null)
returns table (out_on boolean, out_minutes_left numeric, out_chapter_left boolean) as $$
  select d.due,
    case when d.due then greatest(free_chapter_setting('free_chapter_audio_minutes')
      - coalesce((select f.audio_minutes from free_chapters f where f.user_id = p_user_id), 0), 0) else 0 end,
    d.due
      and not exists (select 1 from free_chapter_steps s where s.user_id = p_user_id and s.step = 'chapter' and s.done)
      and (select coalesce(sum(s.attempts), 0) from free_chapter_steps s where s.user_id = p_user_id and s.step = 'chapter') < 2
      and (select coalesce(sum(s.held + s.spent), 0) from free_chapter_steps s where s.user_id = p_user_id) + 24
        <= free_chapter_setting('free_chapter_ink')
  from (select free_chapter_due(p_user_id, p_email_hashes) and free_chapter_site_open() as due) d;
$$ language sql stable security definer set search_path = public, pg_temp;

-- Everyone on a plan today has had more than a free chapter.
insert into free_chapters (user_id, status)
  select b.user_id, 'closed' from ink_balances b where b.tier <> 'free'
on conflict (user_id) do nothing;

-- As in 037, except that work on us does not count towards a person's own
-- daily ceiling. It still counts towards the site's.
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

  select coalesce(sum(u.cost) filter (where u.user_id = p_user_id and not u.on_house), 0), coalesce(sum(u.cost), 0)
    into v_user, v_site
    from (select i.user_id, i.on_house, coalesce(i.billed_ink, i.flat_ink_cost, i.ink_cost, 0) + i.uncollected_ink as cost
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
    'free_chapter_setting(text)',
    'free_chapter_site_open()',
    'free_chapter_due(uuid, text[])',
    'open_free_chapter(uuid, text[])',
    'claim_free_chapter_step(uuid, text, text, text[])',
    'finish_free_chapter_step(uuid, text, text, text, uuid, text, text, integer, integer)',
    'cover_free_chapter_audio(uuid, text, uuid, numeric, numeric, text[])',
    'free_chapter_status(uuid, text[])',
    'check_daily_spend(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
