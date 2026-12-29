-- Undoes 036. Roll the code back first. Refuses to run while anything is set
-- aside, because the old schema has nowhere to keep it.
do $$ begin
  if exists (select 1 from public.chapters where deleted_from is not null)
     or exists (select 1 from public.key_points where deleted_from is not null) then
    raise exception 'Deleted chapters or key points are still set aside. Restore or remove them first.';
  end if;
end $$;
drop function if exists public.save_outline_board(uuid, uuid, jsonb);
drop function if exists public.forget_covered_points(uuid, jsonb);
drop trigger if exists trg_wipe_deleted_outline_rows on public.projects;
drop function if exists public.wipe_deleted_outline_rows();
alter table public.chapters drop constraint if exists chapters_live_or_deleted, drop column if exists deleted_from, drop column if exists deleted_at, alter column project_id set not null;
alter table public.key_points drop constraint if exists key_points_live_or_deleted, drop column if exists deleted_from, drop column if exists deleted_at, drop column if exists deleted_chapter, alter column project_id set not null;
