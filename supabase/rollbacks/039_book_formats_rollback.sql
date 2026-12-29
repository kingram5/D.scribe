-- Undo 039. Roll the code back FIRST: the new code reads these columns.
-- Kept entries stay in their books as ordinary written chapters, with their text.
-- What is lost: which entries were the author's own, their themes, and each book's format.
drop function if exists public.save_kept_entries(uuid, uuid, jsonb);
drop trigger if exists trg_guard_kept_text on public.chapter_contents;
drop function if exists public.guard_kept_text();
drop trigger if exists trg_guard_kept_delete on public.chapters;
drop function if exists public.guard_kept_delete();
alter table public.chapters drop column if exists kept, drop column if exists theme;
alter table public.projects drop constraint if exists projects_book_format_check;
alter table public.projects drop column if exists book_format;
notify pgrst, 'reload schema';
