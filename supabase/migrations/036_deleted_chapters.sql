-- 036: Deleting a chapter or a key point sets it aside instead of wiping it,
-- and the outline board saves in one piece (BMO 2026-12-25, Kyle tg 17532).
--
-- Chapters used to cascade: deleting one took its text and every saved version
-- with it. Now a deleted chapter keeps its row, so everything hanging off it
-- (versions, enrichments, edit history, publisher passes) stays put. It only
-- lets go of its book: project_id becomes null and deleted_from remembers the
-- book. Every query that asks for a book's chapters therefore skips it without
-- a filter to forget, and (project_id, chapter_number) can't collide.
--
-- deleted_from has no foreign key on purpose: a second key from chapters to
-- projects makes the API's embedded `projects(...)` selects ambiguous and
-- breaks them. A trigger on projects does the cascade instead.
--
-- Run this BEFORE the code that uses it ships. The old code never touches the
-- new columns. Paste the whole file into the SQL editor. Re-runnable.
-- Rollback: supabase/rollbacks/036_deleted_chapters_rollback.sql.

alter table public.chapters
  alter column project_id drop not null,
  add column if not exists deleted_from uuid,
  add column if not exists deleted_at timestamptz;
alter table public.key_points
  alter column project_id drop not null,
  add column if not exists deleted_from uuid,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_chapter uuid;

-- A row belongs to a book or was deleted from one, never neither or both.
alter table public.chapters drop constraint if exists chapters_live_or_deleted;
alter table public.chapters add constraint chapters_live_or_deleted
  check ((project_id is null) = (deleted_from is not null));
alter table public.key_points drop constraint if exists key_points_live_or_deleted;
alter table public.key_points add constraint key_points_live_or_deleted
  check ((project_id is null) = (deleted_from is not null));

create index if not exists chapters_deleted_from_idx on public.chapters (deleted_from) where deleted_from is not null;
create index if not exists key_points_deleted_from_idx on public.key_points (deleted_from) where deleted_from is not null;

-- Deleting a book, or the whole account, still wipes everything.
create or replace function public.wipe_deleted_outline_rows() returns trigger as $$
begin
  delete from chapters where deleted_from = old.id;
  delete from key_points where deleted_from = old.id;
  return old;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke execute on function public.wipe_deleted_outline_rows() from public, anon, authenticated;
drop trigger if exists trg_wipe_deleted_outline_rows on public.projects;
create trigger trg_wipe_deleted_outline_rows after delete on public.projects
  for each row execute function public.wipe_deleted_outline_rows();

-- Everything one auto-save of the board changes, all or nothing.
-- p_ops: { add_points[], edit_points[], add_chapters[], edit_chapters[],
--          delete_chapters: uuid[], delete_points: uuid[], order: uuid[] }
-- Only what is named changes. "add" brings a deleted row back when the id is one
-- we set aside, and is harmless to send twice, so a lost reply can be retried.
create or replace function public.save_outline_board(p_project_id uuid, p_user_id uuid, p_ops jsonb)
returns void as $$
declare
  v_item jsonb;
  v_id uuid;
  v_row chapters%rowtype;
  v_n int := 0;
  v_i int;
  v_order uuid[];
  v_now uuid[];
  v_titles jsonb;
begin
  perform 1 from projects where id = p_project_id and user_id = p_user_id for update;
  if not found then raise exception 'project_not_found'; end if;

  -- Note where each point being deleted sits now: the edits below take it out.
  update key_points k set deleted_chapter =
      (select c.id from chapters c where c.project_id = p_project_id and c.key_point_ids ? k.id::text limit 1)
    where k.project_id = p_project_id and coalesce(p_ops->'delete_points', '[]') ? k.id::text;

  -- Points first: chapters refer to them.
  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'add_points', '[]')) loop
    v_id := (v_item->>'id')::uuid;
    insert into key_points (id, project_id, title, summary, supporting_quotes, tags, relevance_score)
    values (v_id, p_project_id, coalesce(v_item->>'title', ''), coalesce(v_item->>'summary', ''),
            coalesce(v_item->'supporting_quotes', '[]'), coalesce(v_item->'tags', '[]'),
            coalesce((v_item->>'relevance_score')::real, 0.5))
    on conflict (id) do update
      set project_id = p_project_id, deleted_from = null, deleted_at = null, deleted_chapter = null,
          title = excluded.title, summary = excluded.summary, supporting_quotes = excluded.supporting_quotes,
          tags = excluded.tags, relevance_score = excluded.relevance_score
      where p_project_id in (key_points.project_id, key_points.deleted_from);
    if not found then raise exception 'outline_changed'; end if;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'edit_points', '[]')) loop
    update key_points set
      title = coalesce(v_item->>'title', title),
      summary = coalesce(v_item->>'summary', summary),
      supporting_quotes = coalesce(v_item->'supporting_quotes', supporting_quotes),
      tags = coalesce(v_item->'tags', tags),
      relevance_score = coalesce((v_item->>'relevance_score')::real, relevance_score)
    where id = (v_item->>'id')::uuid and project_id = p_project_id;
    if not found then raise exception 'outline_changed'; end if;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'add_chapters', '[]')) loop
    v_id := (v_item->>'id')::uuid;
    v_n := v_n + 1;
    select * into v_row from chapters where id = v_id for update;
    if not found then
      -- A number nothing else has; the order below gives it the real one.
      insert into chapters (id, project_id, chapter_number, sort_order, title, summary, key_point_ids, target_word_count)
      values (v_id, p_project_id, 1000000 + v_n, 1000000 + v_n, coalesce(v_item->>'title', ''), coalesce(v_item->>'summary', ''),
              coalesce(v_item->'key_point_ids', '[]'), coalesce((v_item->>'target_word_count')::int, 2500));
    elsif v_row.project_id = p_project_id or v_row.deleted_from = p_project_id then
      if v_row.project_id is null and v_row.chapter_number = 0
         and exists (select 1 from chapters where project_id = p_project_id and chapter_number = 0) then
        raise exception 'foreword_exists';
      end if;
      update chapters set
        project_id = p_project_id, deleted_from = null, deleted_at = null,
        chapter_number = case when v_row.project_id is null and v_row.chapter_number <> 0 then 1000000 + v_n else chapter_number end,
        title = coalesce(v_item->>'title', title),
        summary = coalesce(v_item->>'summary', summary),
        key_point_ids = coalesce(v_item->'key_point_ids', key_point_ids),
        target_word_count = coalesce((v_item->>'target_word_count')::int, target_word_count)
      where id = v_id;
      -- Its points count as covered again if it was written.
      if v_row.project_id is null and v_row.status in ('generated', 'edited') then
        select coalesce(jsonb_agg(k.title), '[]') into v_titles from key_points k
          where k.project_id = p_project_id and coalesce(v_item->'key_point_ids', v_row.key_point_ids) ? k.id::text;
        update projects set narrative_tracker = jsonb_set(narrative_tracker, '{covered_points}', (narrative_tracker->'covered_points') || v_titles)
          where id = p_project_id and jsonb_typeof(narrative_tracker->'covered_points') = 'array';
      end if;
    else
      raise exception 'outline_changed';
    end if;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_ops->'edit_chapters', '[]')) loop
    update chapters set
      title = coalesce(v_item->>'title', title),
      summary = coalesce(v_item->>'summary', summary),
      key_point_ids = coalesce(v_item->'key_point_ids', key_point_ids),
      target_word_count = coalesce((v_item->>'target_word_count')::int, target_word_count)
    where id = (v_item->>'id')::uuid and project_id = p_project_id;
    if not found then raise exception 'outline_changed'; end if;
  end loop;

  for v_id in select value::uuid from jsonb_array_elements_text(coalesce(p_ops->'delete_chapters', '[]')) loop
    select * into v_row from chapters where id = v_id and project_id = p_project_id for update;
    continue when not found; -- already deleted
    -- A write that died leaves this status behind, so only a fresh one counts.
    if v_row.status = 'generating' and v_row.updated_at > now() - interval '10 minutes' then
      raise exception 'chapter_being_written';
    end if;
    update chapters set project_id = null, deleted_from = p_project_id, deleted_at = now() where id = v_id;
    -- Its points go with it, except any that now sit in another chapter (a merge).
    with gone as (
      update key_points k set project_id = null, deleted_from = p_project_id, deleted_at = now(), deleted_chapter = v_id
      where k.project_id = p_project_id and v_row.key_point_ids ? k.id::text
        and not exists (select 1 from chapters c where c.project_id = p_project_id and c.key_point_ids ? k.id::text)
      returning k.title
    ) select coalesce(jsonb_agg(title), '[]') into v_titles from gone;
    perform forget_covered_points(p_project_id, v_titles);
    update projects set narrative_tracker = jsonb_set(narrative_tracker, '{chapter_summaries}',
        coalesce((select jsonb_agg(s) from jsonb_array_elements(narrative_tracker->'chapter_summaries') s
                  where s->>'title' is distinct from v_row.title), '[]'))
      where id = p_project_id and jsonb_typeof(narrative_tracker->'chapter_summaries') = 'array';
  end loop;

  for v_id in select value::uuid from jsonb_array_elements_text(coalesce(p_ops->'delete_points', '[]')) loop
    update key_points k set project_id = null, deleted_from = p_project_id, deleted_at = now()
      where k.id = v_id and k.project_id = p_project_id
      returning jsonb_build_array(k.title) into v_titles;
    continue when not found;
    update chapters set key_point_ids = key_point_ids - v_id::text,
        blended_key_point_ids = blended_key_point_ids - v_id::text
      where project_id = p_project_id and key_point_ids ? v_id::text;
    perform forget_covered_points(p_project_id, v_titles);
  end loop;

  -- Numbers: the order sent, with chapters it doesn't mention keeping their
  -- place. The foreword is chapter 0 and stays there. Unique per book, so
  -- everything moves out of the way first.
  select coalesce(array_agg(id order by chapter_number), '{}') into v_now
    from chapters where project_id = p_project_id and chapter_number <> 0;
  select coalesce(array_agg(id order by at), '{}') into v_order from (
    select value::uuid as id, min(ord) as at
      from jsonb_array_elements_text(coalesce(p_ops->'order', '[]')) with ordinality as o(value, ord)
      where value::uuid = any(v_now) group by 1) sent;
  for v_i in 1 .. coalesce(array_length(v_now, 1), 0) loop
    if not v_now[v_i] = any(v_order) then
      v_order := v_order[1 : v_i - 1] || v_now[v_i] || v_order[v_i :];
    end if;
  end loop;
  if exists (select 1 from chapters c where c.project_id = p_project_id and c.chapter_number <> 0
             and c.chapter_number is distinct from array_position(v_order, c.id)) then
    update chapters set chapter_number = 2000000 + array_position(v_order, id)
      where project_id = p_project_id and chapter_number <> 0;
    update chapters set chapter_number = array_position(v_order, id), sort_order = array_position(v_order, id) - 1
      where project_id = p_project_id and chapter_number <> 0;
  end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- The writer is told which points earlier chapters covered. A deleted one isn't.
create or replace function public.forget_covered_points(p_project_id uuid, p_titles jsonb) returns void as $$
  update projects set narrative_tracker = jsonb_set(narrative_tracker, '{covered_points}',
      coalesce((select jsonb_agg(t) from jsonb_array_elements(narrative_tracker->'covered_points') t where not p_titles @> t), '[]'))
    where id = p_project_id and jsonb_typeof(narrative_tracker->'covered_points') = 'array';
$$ language sql security definer set search_path = public, pg_temp;

revoke execute on function public.save_outline_board(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.forget_covered_points(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_outline_board(uuid, uuid, jsonb) to service_role;
grant execute on function public.forget_covered_points(uuid, jsonb) to service_role;
