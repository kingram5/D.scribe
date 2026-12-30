-- Rollback for 039_prayer_books.sql. Take the code that uses it off the site first.
-- LOSES: every book's format, the themes, which words of a recording belong to
-- which entry, which look-alikes were kept, and the ideas. The entries themselves stay, as ordinary chapters.
drop function if exists public.settle_repeat(uuid, uuid, uuid, uuid, uuid);
drop function if exists public.add_entry(uuid, uuid, text, text, jsonb, integer);
drop function if exists public.remove_entries(uuid, uuid, uuid[]);
drop function if exists public.add_picked_ideas(uuid, uuid, integer);
drop function if exists public.arrange_entries(uuid, uuid, jsonb);
drop function if exists public.save_entry_ideas(uuid, uuid, integer, jsonb, jsonb, jsonb);
drop function if exists public.save_entry_cut(uuid, uuid, uuid, jsonb, integer, jsonb);
drop function if exists public.settle_entry_ink(uuid, uuid, jsonb);
drop function if exists public.regroup_entries(uuid);
drop function if exists public.lock_entry_book(uuid, uuid);
drop table if exists public.entry_ideas;
alter table public.transcripts drop column if exists entries_cut_at;
alter table public.chapters
  drop constraint if exists chapters_source_spans_check,
  drop column if exists kept_beside,
  drop column if exists source_spans,
  drop column if exists theme;
alter table public.projects
  drop constraint if exists projects_book_format_check,
  drop column if exists book_format;
notify pgrst, 'reload schema';
