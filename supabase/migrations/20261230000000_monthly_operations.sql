-- Preserve atomic save and stale-version guards; allow a calendar month plus full boundary weeks (up to 42 days).
create or replace function public.save_schedule_draft(
  p_year uuid, p_actor uuid, p_revision text, p_previous uuid,
  p_snapshot jsonb, p_result jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare current_revision text; current_published uuid; new_id uuid; first_day date; last_day date;
begin
  if not exists(select 1 from public.school_members where user_id=p_actor and role='admin') then
    raise exception 'Administrator access required';
  end if;
  perform id from public.academic_years where id=p_year and is_active for update;
  if not found then raise exception 'Academic year changed'; end if;
  lock table public.teachers, public.classes, public.subjects, public.class_subjects in share mode;
  current_revision := md5(public.schedule_master_data()::text);
  if current_revision is distinct from p_revision then raise exception 'School data changed; regenerate the draft'; end if;
  select id into current_published from public.schedule_versions where academic_year_id=p_year and status='published';
  if current_published is distinct from p_previous then raise exception 'Published schedule changed; regenerate the draft'; end if;
  if coalesce(p_result->>'status','') not in ('OPTIMAL','FEASIBLE')
    or jsonb_typeof(p_result->'assignments') is distinct from 'array'
    or jsonb_typeof(p_result->'weekly_off') is distinct from 'array'
    or jsonb_typeof(p_result->'workload') is distinct from 'object'
    or jsonb_typeof(p_snapshot->'calendar') is distinct from 'array'
  then raise exception 'Invalid solver result'; end if;
  if jsonb_array_length(p_result->'assignments')=0 then raise exception 'Empty schedule'; end if;
  select min((d->>'id')::date),max((d->>'id')::date) into first_day,last_day
    from jsonb_array_elements(p_snapshot->'calendar') d;
  if first_day is null or last_day-first_day>(case when p_snapshot->>'planning_mode'='operations' and p_snapshot->>'operations_month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then 41 else 31 end) then raise exception 'Invalid planning horizon'; end if;
  insert into public.schedule_versions(academic_year_id,created_by,horizon_start,horizon_end,
    master_revision,base_published_id,snapshot,result)
  values(p_year,p_actor,first_day,last_day,p_revision,p_previous,p_snapshot,p_result)
  returning id into new_id;
  return new_id;
end
$$;
revoke all on function public.save_schedule_draft(uuid,uuid,text,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_schedule_draft(uuid,uuid,text,uuid,jsonb,jsonb) to service_role;

