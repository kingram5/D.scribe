-- 039: Books made of short entries (prayers, devotions) instead of chapters.
--
-- An entry IS a chapters row, so the editor, version history and export keep
-- working. chapter_number is always the reading order, theme by theme.
--
-- projects.book_format        what kind of book this is. Every book today is 'chapters'.
-- chapters.theme              the heading an entry sits under.
-- chapters.source_spans       where the author's own words are:
--                             [{transcript_id, seg, start, end, text}], text copied
--                             by the server. Null = nothing said yet, to be written.
--                             head = the heading typed above it, which gave the title.
-- chapters.kept_beside        entries that look like this one and that the author
--                             chose to keep as well, so they are not asked again.
-- projects.entry_mode         'keep' = the author's words go in untouched, 'improve' = T.H.E.O. tightens them.
-- chapters.entry_mode         the same for one entry; null = as the book.
-- projects.entry_feel         what the author asked for on the first ones written:
--                             {tones, notes, agreed}. Null = nothing asked yet.
-- transcripts.entries_cut_at  this recording has been cut into entries.
-- entry_ideas                 T.H.E.O.'s suggestions and the author's pick.
--
-- Runs in ANY ORDER relative to 036, 037 and 038: it reads nothing they add,
-- and nothing they do touches these columns (checked both ways round).
-- Run it BEFORE the code that uses it ships; the code running today never
-- touches the new columns. Paste the whole file into the SQL editor.
-- Re-runnable. Rollback: supabase/rollbacks/039_prayer_books_rollback.sql.

alter table public.projects add column if not exists book_format text not null default 'chapters';
alter table public.projects drop constraint if exists projects_book_format_check;
alter table public.projects add constraint projects_book_format_check
  check (book_format in ('chapters', 'devotional', 'collection', 'story', 'workbook'));

alter table public.projects
  add column if not exists entry_mode text not null default 'keep',
  add column if not exists entry_feel jsonb;
alter table public.projects drop constraint if exists projects_entry_mode_check;
alter table public.projects add constraint projects_entry_mode_check check (entry_mode in ('keep', 'improve'));

alter table public.chapters
  add column if not exists entry_mode text,
  add column if not exists theme text,
  add column if not exists source_spans jsonb,
  add column if not exists kept_beside uuid[] not null default '{}';
alter table public.chapters drop constraint if exists chapters_entry_mode_check;
alter table public.chapters add constraint chapters_entry_mode_check check (entry_mode in ('keep', 'improve'));
alter table public.chapters drop constraint if exists chapters_source_spans_check;
alter table public.chapters add constraint chapters_source_spans_check
  check (source_spans is null or jsonb_typeof(source_spans) = 'array');

alter table public.transcripts add column if not exists entries_cut_at timestamptz;

create table if not exists public.entry_ideas (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  theme text not null,
  title text not null,
  pick text check (pick in ('talk', 'write')),
  skipped boolean not null default false,
  -- The conversation it was talked through in, then the entry that came of it.
  transcript_id uuid references public.transcripts(id) on delete set null,
  chapter_id uuid references public.chapters(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_entry_ideas_project on public.entry_ideas(project_id);
create index if not exists idx_entry_ideas_transcript on public.entry_ideas(transcript_id);
create index if not exists idx_entry_ideas_chapter on public.entry_ideas(chapter_id);
alter table public.entry_ideas enable row level security;
drop policy if exists "read own entry ideas" on public.entry_ideas;
create policy "read own entry ideas" on public.entry_ideas for select
  using (project_id in (select id from public.projects where user_id = auth.uid()));
-- no client write policy: all writes go through API routes (service role)

-- Lock an entry book its owner is changing. Raises for anyone else's, or a chapters book.
create or replace function public.lock_entry_book(p_project_id uuid, p_user_id uuid) returns void as $$
begin
  perform 1 from projects
   where id = p_project_id and user_id = p_user_id and book_format in ('devotional', 'collection')
   for update;
  if not found then raise exception 'not_an_entry_book'; end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Reading order: entries without a theme, then each theme where its first entry stands.
-- Two passes, because (project_id, chapter_number) is unique. The foreword (0) stays put.
create or replace function public.regroup_entries(p_project_id uuid) returns void as $$
begin
  update chapters set chapter_number = chapter_number + 1000000
   where project_id = p_project_id and chapter_number > 0;
  with first_of as (
    select id, theme, chapter_number, min(chapter_number) over (partition by theme) as theme_at
      from chapters where project_id = p_project_id and chapter_number > 0
  ), numbered as (
    select id, row_number() over (order by (theme is not null), theme_at, chapter_number) as n from first_of
  )
  update chapters c set chapter_number = numbered.n, sort_order = numbered.n
    from numbered where c.id = numbered.id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- The Ink for a model call, taken by the usual settlement but inside the save it paid
-- for: a save that fails takes nothing. p_charge: the hold and what was used (inkCharge
-- in src/lib/ink.ts), or null when no model was called.
create or replace function public.settle_entry_ink(p_project_id uuid, p_user_id uuid, p_charge jsonb) returns void as $$
begin
  if p_charge is null or jsonb_typeof(p_charge) = 'null' then return; end if;
  perform 1 from ink_reservations where id = (p_charge->>'reservation_id')::uuid and user_id = p_user_id;
  if not found then raise exception 'Ink reservation is unavailable'; end if;
  if (p_charge->>'v2')::boolean then
    perform settle_ink_reservation_v2((p_charge->>'reservation_id')::uuid, p_project_id, p_charge->>'operation', p_charge->>'model',
      (p_charge->>'input_tokens')::integer, (p_charge->>'output_tokens')::integer, null, (p_charge->>'cache_read_tokens')::integer, (p_charge->>'cache_write_tokens')::integer);
  else
    perform settle_ink_reservation((p_charge->>'reservation_id')::uuid, p_project_id, p_charge->>'operation', p_charge->>'model',
      (p_charge->>'input_tokens')::integer, (p_charge->>'output_tokens')::integer, null);
  end if;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Save what one recording or document was cut into, all or nothing. p_entries: [{title, spans}].
-- Returns how many were added, or -1 when that recording was already cut (a second
-- tab, a retry): nothing is ever cut or charged twice. A talked-through idea gives its theme to
-- the first entry; any others are grouped like all the rest. If nothing came of the
-- talk the idea is open again.
create or replace function public.save_entry_cut(p_project_id uuid, p_user_id uuid, p_transcript_id uuid, p_entries jsonb, p_target_words integer, p_charge jsonb default null)
returns integer as $$
declare
  v_idea entry_ideas%rowtype;
  v_item jsonb;
  v_id uuid;
  v_first uuid;
  v_next integer;
  v_added integer := 0;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  update transcripts set entries_cut_at = now()
   where id = p_transcript_id and project_id = p_project_id and entries_cut_at is null;
  if not found then return -1; end if;
  perform settle_entry_ink(p_project_id, p_user_id, p_charge);

  select * into v_idea from entry_ideas
   where project_id = p_project_id and transcript_id = p_transcript_id and chapter_id is null
   order by created_at limit 1;
  select greatest(coalesce(max(chapter_number), 0), 0) + 1 into v_next from chapters where project_id = p_project_id;

  for v_item in select * from jsonb_array_elements(p_entries) loop
    insert into chapters (project_id, chapter_number, sort_order, title, summary, key_point_ids, target_word_count, status, theme, source_spans)
    values (p_project_id, v_next, v_next, v_item->>'title', '', '[]'::jsonb, p_target_words, 'outlined', case when v_first is null then v_idea.theme end, v_item->'spans')
    returning id into v_id;
    v_first := coalesce(v_first, v_id);
    v_next := v_next + 1;
    v_added := v_added + 1;
  end loop;

  if v_idea.id is not null then
    if v_first is null then
      update entry_ideas set pick = null, transcript_id = null where id = v_idea.id;
    else
      update entry_ideas set chapter_id = v_first where id = v_idea.id;
    end if;
  end if;
  perform regroup_entries(p_project_id);
  return v_added;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Set the order and the themes. p_order: [{id, theme}], every entry of the book
-- exactly once, as the author sees it. False when the book changed underneath.
create or replace function public.arrange_entries(p_project_id uuid, p_user_id uuid, p_order jsonb)
returns boolean as $$
declare v_have integer; v_match integer;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  select count(*) into v_have from chapters where project_id = p_project_id and chapter_number > 0;
  select count(distinct c.id) into v_match
    from jsonb_array_elements(p_order) o
    join chapters c on c.id = (o->>'id')::uuid and c.project_id = p_project_id and c.chapter_number > 0;
  if v_match <> v_have or jsonb_array_length(p_order) <> v_have then return false; end if;

  update chapters set chapter_number = chapter_number + 1000000
   where project_id = p_project_id and chapter_number > 0;
  update chapters c set chapter_number = o.n, theme = nullif(btrim(o.item->>'theme'), '')
    from jsonb_array_elements(p_order) with ordinality as o(item, n)
   where c.id = (o.item->>'id')::uuid;
  perform regroup_entries(p_project_id);
  return true;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Put entries without a theme under one, and add ideas for the places still open.
-- p_themes: [{id, theme}], p_ideas: [{theme, title}]. New ones go behind what is there:
-- a theme never moves because an entry joined it, and one the author placed meanwhile
-- stays where it is. False, and no charge, when there was nothing left to add.
create or replace function public.save_entry_ideas(p_project_id uuid, p_user_id uuid, p_target integer, p_themes jsonb, p_ideas jsonb, p_charge jsonb default null)
returns boolean as $$
declare v_themed integer; v_ideas integer; v_room integer; v_from integer;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  update chapters c set theme = btrim(t->>'theme'), chapter_number = c.chapter_number + 1000000
    from jsonb_array_elements(p_themes) t
   where c.id = (t->>'id')::uuid and c.project_id = p_project_id and c.chapter_number > 0 and c.theme is null and btrim(t->>'theme') <> '';
  get diagnostics v_themed = row_count;

  select p_target - (select count(*) from chapters where project_id = p_project_id and chapter_number > 0)
       - (select count(*) from entry_ideas where project_id = p_project_id and not skipped and chapter_id is null) into v_room;
  select coalesce(max(sort_order), 0) into v_from from entry_ideas where project_id = p_project_id;
  insert into entry_ideas (project_id, theme, title, sort_order)
  select p_project_id, i.item->>'theme', i.item->>'title', v_from + i.n
    from jsonb_array_elements(p_ideas) with ordinality as i(item, n)
   where i.n <= greatest(v_room, 0);
  get diagnostics v_ideas = row_count;

  if v_themed + v_ideas = 0 then return false; end if;
  perform regroup_entries(p_project_id);
  perform settle_entry_ink(p_project_id, p_user_id, p_charge);
  return true;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- "Done": every idea picked as "Have it written" becomes an entry with no words yet.
create or replace function public.add_picked_ideas(p_project_id uuid, p_user_id uuid, p_target_words integer)
returns integer as $$
declare
  v_idea entry_ideas%rowtype;
  v_id uuid;
  v_next integer;
  v_added integer := 0;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  select greatest(coalesce(max(chapter_number), 0), 0) + 1 into v_next from chapters where project_id = p_project_id;
  for v_idea in
    select * from entry_ideas
     where project_id = p_project_id and pick = 'write' and not skipped and chapter_id is null and transcript_id is null
     order by sort_order, created_at
  loop
    insert into chapters (project_id, chapter_number, sort_order, title, summary, key_point_ids, target_word_count, status, theme)
    values (p_project_id, v_next, v_next, v_idea.title, '', '[]'::jsonb, p_target_words, 'outlined', v_idea.theme)
    returning id into v_id;
    update entry_ideas set chapter_id = v_id where id = v_idea.id;
    v_next := v_next + 1;
    v_added := v_added + 1;
  end loop;
  perform regroup_entries(p_project_id);
  return v_added;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- One entry made by hand from words the cut left over.
create or replace function public.add_entry(p_project_id uuid, p_user_id uuid, p_title text, p_theme text, p_spans jsonb, p_target_words integer)
returns uuid as $$
declare v_id uuid; v_next integer;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  select greatest(coalesce(max(chapter_number), 0), 0) + 1 into v_next from chapters where project_id = p_project_id;
  insert into chapters (project_id, chapter_number, sort_order, title, summary, key_point_ids, target_word_count, status, theme, source_spans)
  values (p_project_id, v_next, v_next, p_title, '', '[]'::jsonb, p_target_words, 'outlined', nullif(btrim(p_theme), ''), p_spans)
  returning id into v_id;
  perform regroup_entries(p_project_id);
  return v_id;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Take entries out. Their words are still in the recording and show as leftover.
-- An idea that became one of them is not offered again.
create or replace function public.remove_entries(p_project_id uuid, p_user_id uuid, p_ids uuid[])
returns integer as $$
declare v_removed integer;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  update entry_ideas set skipped = true where project_id = p_project_id and chapter_id = any(p_ids);
  delete from chapters where project_id = p_project_id and chapter_number > 0 and id = any(p_ids);
  get diagnostics v_removed = row_count;
  perform regroup_entries(p_project_id);
  return v_removed;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Two entries that look like the same prayer. p_drop: the one that goes (its words are
-- leftover again), or null to keep both and not be asked about this pair again.
-- False when either is no longer there, so a second tab can't take away both.
create or replace function public.settle_repeat(p_project_id uuid, p_user_id uuid, p_first uuid, p_second uuid, p_drop uuid)
returns boolean as $$
declare v_have integer;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  select count(*) into v_have from chapters
   where project_id = p_project_id and chapter_number > 0 and id in (p_first, p_second);
  if v_have <> 2 or p_drop not in (p_first, p_second) then return false; end if;
  if p_drop is null then
    update chapters set kept_beside = array_append(array_remove(kept_beside, p_second), p_second) where id = p_first;
  else
    perform remove_entries(p_project_id, p_user_id, array[p_drop]);
  end if;
  return true;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Keep or improve. p_id null = the whole book, which sets all of them. For one entry it
-- is a request to redo it, so a text the author edited by hand stops being final
-- (it stays in the version history). False when there is nothing to choose for.
create or replace function public.set_entry_mode(p_project_id uuid, p_user_id uuid, p_id uuid, p_mode text)
returns boolean as $$
declare v_book text;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  if p_id is null then
    update projects set entry_mode = p_mode where id = p_project_id;
    update chapters set entry_mode = null where project_id = p_project_id and entry_mode is not null;
    return true;
  end if;
  select entry_mode into v_book from projects where id = p_project_id;
  update chapters
     set status = case when status = 'edited' and coalesce(entry_mode, v_book) <> p_mode then 'outlined' else status end,
         entry_mode = p_mode
   where id = p_id and project_id = p_project_id and chapter_number > 0 and source_spans is not null;
  return found;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Save the text of one or more entries as a new version each, and take the Ink for them
-- in the same step. p_texts: [{id, how, spans, version, content, words, params}]. One is
-- skipped when it is no longer what it was written from: a newer version was saved
-- (another tab, an edit by hand), its words changed, or the author switched keep/improve.
-- p_charge as in settle_entry_ink, plus asked = how many the model call was for: only the
-- share that was saved is charged, and nothing at all when none was. Returns how many.
create or replace function public.save_entry_texts(p_project_id uuid, p_user_id uuid, p_texts jsonb, p_charge jsonb default null)
returns integer as $$
declare
  v_item jsonb;
  v_entry chapters%rowtype;
  v_book text;
  v_saved integer := 0;
  v_share numeric;
begin
  perform lock_entry_book(p_project_id, p_user_id);
  select entry_mode into v_book from projects where id = p_project_id;
  for v_item in select * from jsonb_array_elements(p_texts) loop
    select * into v_entry from chapters
     where id = (v_item->>'id')::uuid and project_id = p_project_id and chapter_number > 0 for update;
    continue when not found
      or btrim(coalesce(v_item->>'content', '')) = ''
      or v_entry.source_spans is distinct from nullif(v_item->'spans', 'null'::jsonb)
      or v_item->>'how' is distinct from (case when v_entry.source_spans is null then 'written'
           when coalesce(v_entry.entry_mode, v_book) = 'keep' then 'as_is' else 'improved' end)
      or (v_item->>'version')::integer is distinct from
         (select coalesce(max(version), 0) from chapter_contents where chapter_id = v_entry.id);
    insert into chapter_contents (chapter_id, content, word_count, generation_params, version)
    values (v_entry.id, v_item->>'content', (v_item->>'words')::integer, coalesce(v_item->'params', '{}'::jsonb), (v_item->>'version')::integer + 1);
    update chapters set status = 'generated' where id = v_entry.id;
    v_saved := v_saved + 1;
  end loop;
  if v_saved > 0 and jsonb_typeof(p_charge) = 'object' then
    v_share := least(1, v_saved::numeric / greatest(coalesce((p_charge->>'asked')::integer, v_saved), 1));
    perform settle_entry_ink(p_project_id, p_user_id, p_charge || jsonb_build_object(
      'input_tokens', round((p_charge->>'input_tokens')::numeric * v_share)::integer,
      'output_tokens', round((p_charge->>'output_tokens')::numeric * v_share)::integer));
  end if;
  return v_saved;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

-- Take a sentence off an entry: its spans before and after. False when they changed meanwhile.
create or replace function public.trim_entry(p_project_id uuid, p_user_id uuid, p_id uuid, p_from jsonb, p_to jsonb)
returns boolean as $$
begin
  perform lock_entry_book(p_project_id, p_user_id);
  if jsonb_array_length(p_to) = 0 then return false; end if;
  update chapters set source_spans = p_to
   where id = p_id and project_id = p_project_id and chapter_number > 0 and source_spans = p_from;
  return found;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

revoke execute on function public.set_entry_mode(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.save_entry_texts(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.trim_entry(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.set_entry_mode(uuid, uuid, uuid, text) to service_role;
grant execute on function public.save_entry_texts(uuid, uuid, jsonb, jsonb) to service_role;
grant execute on function public.trim_entry(uuid, uuid, uuid, jsonb, jsonb) to service_role;
revoke execute on function public.lock_entry_book(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.regroup_entries(uuid) from public, anon, authenticated;
revoke execute on function public.settle_entry_ink(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.save_entry_ideas(uuid, uuid, integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.save_entry_cut(uuid, uuid, uuid, jsonb, integer, jsonb) from public, anon, authenticated;
revoke execute on function public.arrange_entries(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.add_picked_ideas(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public.add_entry(uuid, uuid, text, text, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.remove_entries(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.settle_repeat(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.save_entry_ideas(uuid, uuid, integer, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.save_entry_cut(uuid, uuid, uuid, jsonb, integer, jsonb) to service_role;
grant execute on function public.arrange_entries(uuid, uuid, jsonb) to service_role;
grant execute on function public.add_picked_ideas(uuid, uuid, integer) to service_role;
grant execute on function public.add_entry(uuid, uuid, text, text, jsonb, integer) to service_role;
grant execute on function public.remove_entries(uuid, uuid, uuid[]) to service_role;
grant execute on function public.settle_repeat(uuid, uuid, uuid, uuid, uuid) to service_role;

notify pgrst, 'reload schema';
