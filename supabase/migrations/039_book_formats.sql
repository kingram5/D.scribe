-- 039: Book formats, and writing the author already finished
-- (BMO 2026-12-29, Kyle tg 17672).
--
-- projects.book_format  what kind of book this is. Every book today is 'chapters'.
-- chapters.kept         the author wrote this entry; nothing but the author may change it.
-- chapters.theme        the heading an entry is grouped under in a devotional or collection.
--
-- The routes refuse to rewrite a kept entry before any Ink is spent. The
-- triggers here are the backstop for a route that forgets.
--
-- Run AFTER 036, and BEFORE the code that uses it ships. The code running today
-- never touches the new columns. Paste the whole file into the SQL editor.
-- Re-runnable. Rollback: supabase/rollbacks/039_book_formats_rollback.sql.

alter table public.projects add column if not exists book_format text not null default 'chapters';
alter table public.projects drop constraint if exists projects_book_format_check;
alter table public.projects add constraint projects_book_format_check
  check (book_format in ('chapters', 'devotional', 'collection', 'story', 'workbook'));

alter table public.chapters
  add column if not exists kept boolean not null default false,
  add column if not exists theme text;

-- A kept entry's text changes only by the author's own hand: a save in the
-- editor (manual_edit) or bringing back an older version (restored_from).
create or replace function public.guard_kept_text() returns trigger as $$
begin
  if exists (select 1 from chapters c where c.id = new.chapter_id and c.kept) then
    if tg_op = 'UPDATE' then
      if new.content is distinct from old.content then raise exception 'kept_entry'; end if;
    elsif not (coalesce(new.generation_params->>'manual_edit', '') = 'true' or coalesce(new.generation_params, '{}'::jsonb) ? 'restored_from') then
      raise exception 'kept_entry';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke execute on function public.guard_kept_text() from public, anon, authenticated;
drop trigger if exists trg_guard_kept_text on public.chapter_contents;
create trigger trg_guard_kept_text before insert or update on public.chapter_contents
  for each row execute function public.guard_kept_text();

-- Rebuilding an outline deletes every chapter of the book. Not these. (Deleting
-- the whole book still works: the book is already gone when its rows follow.
-- Deleting one entry in the app sets it aside, migration 036.)
create or replace function public.guard_kept_delete() returns trigger as $$
begin
  if old.kept and exists (select 1 from projects p where p.id = old.project_id) then
    raise exception 'kept_entry';
  end if;
  return old;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke execute on function public.guard_kept_delete() from public, anon, authenticated;
drop trigger if exists trg_guard_kept_delete on public.chapters;
create trigger trg_guard_kept_delete before delete on public.chapters
  for each row execute function public.guard_kept_delete();

-- Save a batch of finished pieces at the end of the book, all or nothing.
-- p_entries: [{ id, title, theme, content, word_count }]. The browser makes the
-- ids, so sending the same batch twice (a lost reply) adds nothing the second time.
create or replace function public.save_kept_entries(p_project_id uuid, p_user_id uuid, p_entries jsonb)
returns integer as $$
declare
  v_item jsonb;
  v_id uuid;
  v_row chapters%rowtype;
  v_next integer;
  v_added integer := 0;
begin
  perform 1 from projects where id = p_project_id and user_id = p_user_id for update;
  if not found then raise exception 'project_not_found'; end if;
  if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'invalid_entries'; end if;

  select coalesce(max(chapter_number), 0) into v_next from chapters where project_id = p_project_id;
  for v_item in select value from jsonb_array_elements(p_entries) with ordinality as e(value, ord) order by ord loop
    if btrim(coalesce(v_item->>'title', '')) = '' or btrim(coalesce(v_item->>'content', ''), E' \t\r\n') = '' then
      raise exception 'invalid_entries';
    end if;
    v_id := (v_item->>'id')::uuid;
    select * into v_row from chapters where id = v_id;
    if found then
      if p_project_id in (v_row.project_id, v_row.deleted_from) then continue; end if;
      raise exception 'invalid_entries';
    end if;
    v_next := v_next + 1;
    insert into chapters (id, project_id, chapter_number, sort_order, title, summary, key_point_ids, target_word_count, status, kept, theme)
    values (v_id, p_project_id, v_next, v_next - 1, v_item->>'title', '', '[]',
            greatest(1, coalesce((v_item->>'word_count')::int, 1)), 'edited', true, nullif(btrim(v_item->>'theme'), ''));
    insert into chapter_contents (chapter_id, content, word_count, generation_params, version)
    values (v_id, v_item->>'content', coalesce((v_item->>'word_count')::int, 0), '{"manual_edit": true, "kept": true}', 1);
    v_added := v_added + 1;
  end loop;
  return v_added;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;
revoke execute on function public.save_kept_entries(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_kept_entries(uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
