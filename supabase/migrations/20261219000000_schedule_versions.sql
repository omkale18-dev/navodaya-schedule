-- Dated schedules coexist with the legacy recurring timetable.
begin;
create table public.schedule_versions (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  horizon_start date not null,
  horizon_end date not null check (horizon_end >= horizon_start),
  master_revision text not null,
  base_published_id uuid references public.schedule_versions(id),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  snapshot jsonb not null,
  result jsonb not null,
  check (jsonb_typeof(snapshot) = 'object'),
  check (jsonb_typeof(result) = 'object'),
  check (coalesce(result->>'status','') in ('OPTIMAL','FEASIBLE'))
);
create unique index schedule_one_published_per_year
  on public.schedule_versions(academic_year_id) where status = 'published';
create index schedule_versions_year_created on public.schedule_versions(academic_year_id, created_at desc);
alter table public.schedule_versions enable row level security;
revoke all on public.schedule_versions from public, anon, authenticated;
grant select on public.schedule_versions to authenticated;
create policy schedule_admin_read on public.schedule_versions for select to authenticated
  using ((select public.school_role()) = 'admin');
-- Never grant browser-facing INSERT/UPDATE/DELETE: only verified server results enter this table.

create function public.schedule_master_data() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'teachers', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.teachers t),'[]'::jsonb),
    'classes', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from public.classes c),'[]'::jsonb),
    'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.id) from public.subjects s),'[]'::jsonb),
    'mappings', coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from public.class_subjects m),'[]'::jsonb)
  )
$$;
revoke all on function public.schedule_master_data() from public, anon, authenticated;

create function public.get_schedule_master(p_year uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare master jsonb; previous uuid;
begin
  if public.school_role() is distinct from 'admin' then raise exception 'Administrator access required'; end if;
  if not exists(select 1 from public.academic_years where id=p_year and is_active) then
    raise exception 'Select the active academic year';
  end if;
  master := public.schedule_master_data();
  select id into previous from public.schedule_versions where academic_year_id=p_year and status='published';
  return jsonb_build_object('data',master,'revision',md5(master::text),'published_id',previous);
end
$$;
revoke all on function public.get_schedule_master(uuid) from public, anon;
grant execute on function public.get_schedule_master(uuid) to authenticated;

create function public.get_published_schedule(p_year uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare published jsonb;
begin
  if coalesce(public.school_role(),'') not in ('admin','staff') then raise exception 'School access required'; end if;
  select jsonb_build_object('id',id,'horizon_start',horizon_start,'horizon_end',horizon_end,
    'published_at',published_at,'result',result)
  into published from public.schedule_versions where academic_year_id=p_year and status='published';
  return published;
end
$$;
revoke all on function public.get_published_schedule(uuid) from public, anon;
grant execute on function public.get_published_schedule(uuid) to authenticated;

-- These two routines are intentionally inaccessible to authenticated clients.
-- A server with the service role calls them only after verifying the acting admin and the solver result.
create function public.save_schedule_draft(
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
  if first_day is null or last_day-first_day>31 then raise exception 'Invalid planning horizon'; end if;
  insert into public.schedule_versions(academic_year_id,created_by,horizon_start,horizon_end,
    master_revision,base_published_id,snapshot,result)
  values(p_year,p_actor,first_day,last_day,p_revision,p_previous,p_snapshot,p_result)
  returning id into new_id;
  return new_id;
end
$$;
revoke all on function public.save_schedule_draft(uuid,uuid,text,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_schedule_draft(uuid,uuid,text,uuid,jsonb,jsonb) to service_role;

create function public.publish_schedule_draft(p_version uuid, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare draft public.schedule_versions%rowtype; current_published uuid; selected_year uuid;
begin
  if not exists(select 1 from public.school_members where user_id=p_actor and role='admin') then
    raise exception 'Administrator access required';
  end if;
  select academic_year_id into selected_year from public.schedule_versions where id=p_version;
  if not found then raise exception 'Draft not found'; end if;
  -- Same per-year lock order as save; concurrent publishers cannot overwrite one another.
  perform id from public.academic_years where id=selected_year and is_active for update;
  if not found then raise exception 'Academic year is no longer active'; end if;
  lock table public.teachers, public.classes, public.subjects, public.class_subjects in share mode;
  select * into draft from public.schedule_versions where id=p_version for update;
  if draft.status is distinct from 'draft' then raise exception 'Only an unpublished draft can be published'; end if;
  if draft.master_revision is distinct from md5(public.schedule_master_data()::text) then
    raise exception 'School data changed; regenerate the draft';
  end if;
  select id into current_published from public.schedule_versions
    where academic_year_id=selected_year and status='published';
  if current_published is distinct from draft.base_published_id then
    raise exception 'A newer schedule was published; regenerate the draft';
  end if;
  update public.schedule_versions set status='archived' where id=current_published;
  update public.schedule_versions set status='published',published_at=now() where id=p_version;
  update public.academic_years set generated_date=now() where id=selected_year;
  return p_version;
end
$$;
revoke all on function public.publish_schedule_draft(uuid,uuid) from public, anon, authenticated;
grant execute on function public.publish_schedule_draft(uuid,uuid) to service_role;
commit;
