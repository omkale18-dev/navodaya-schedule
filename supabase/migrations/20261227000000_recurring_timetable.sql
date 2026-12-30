-- Existing version storage and atomic publication remain unchanged. A dated
-- operational snapshot references its immutable regular timetable in history.
-- Staff can view that regular result, never its private planning inputs.
create or replace function public.get_published_schedule(p_year uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare published jsonb; active_row public.schedule_versions%rowtype; routine jsonb;
begin
  if coalesce(public.school_role(),'') not in ('admin','staff') then raise exception 'School access required'; end if;
  select * into active_row from public.schedule_versions where academic_year_id=p_year and status='published';
  if not found then return null; end if;
  published := jsonb_build_object('id',active_row.id,'horizon_start',active_row.horizon_start,'horizon_end',active_row.horizon_end,
    'published_at',active_row.published_at,'result',active_row.result);
  if active_row.snapshot->>'planning_mode'='operations' then
    select jsonb_build_object('id',id,'horizon_start',horizon_start,'horizon_end',horizon_end,'result',result)
    into routine from public.schedule_versions
    where id::text=active_row.snapshot->>'routine_id' and academic_year_id=p_year
      and status in ('published','archived') and snapshot->>'planning_mode'='routine';
    if routine is not null then published := published || jsonb_build_object('routine',routine); end if;
  end if;
  return published;
end $$;
revoke all on function public.get_published_schedule(uuid) from public,anon;
grant execute on function public.get_published_schedule(uuid) to authenticated;
