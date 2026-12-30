begin;
alter table public.classes add column associate_teacher_id uuid references public.teachers(id) on delete set null;
alter table public.classes add constraint different_class_teachers check (associate_teacher_id is null or associate_teacher_id is distinct from class_teacher_id);

-- A consistent logical export of school data only. No auth records, memberships or secrets.
create function public.export_school_backup() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if public.school_role() is distinct from 'admin' then raise exception 'Administrator access required'; end if;
 return jsonb_build_object('format','campusora-school-backup-v1','data',jsonb_build_object(
 'academic_years',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.academic_years t),'[]'::jsonb),
 'teachers',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.teachers t),'[]'::jsonb),
 'classes',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.classes t),'[]'::jsonb),
 'subjects',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.subjects t),'[]'::jsonb),
 'class_subjects',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.class_subjects t),'[]'::jsonb),
 'schedule_versions',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.schedule_versions t),'[]'::jsonb),
 'timetable_slots',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.timetable_slots t),'[]'::jsonb),
 'workload_tracker',coalesce((select jsonb_agg(to_jsonb(t) order by id) from public.workload_tracker t),'[]'::jsonb)));
end $$;
revoke all on function public.export_school_backup() from public,anon;
grant execute on function public.export_school_backup() to authenticated;

-- No CASCADE, no auth mutations, no client-supplied table names.
create function public.reset_school_data(p_scope text,p_confirmation text,p_backup jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if public.school_role() is distinct from 'admin' then raise exception 'Administrator access required'; end if;
 if p_scope is null or p_scope not in ('schedules','school') or p_confirmation is distinct from
   (case p_scope when 'schedules' then 'CLEAR SCHEDULES' else 'RESET SCHOOL' end) then raise exception 'Invalid reset confirmation'; end if;
 -- Serialize against publication, generation and imports before comparing the downloaded snapshot.
 lock table public.academic_years in access exclusive mode;
 lock table public.teachers,public.classes,public.subjects,public.class_subjects,public.schedule_versions,public.timetable_slots,public.workload_tracker in access exclusive mode;
 if p_backup is distinct from public.export_school_backup() then raise exception 'School data changed; download a fresh backup before resetting'; end if;
 if p_scope='school' then
   truncate public.schedule_versions,public.timetable_slots,public.workload_tracker,public.class_subjects,public.classes,public.subjects,public.teachers,public.academic_years;
 else
   truncate public.schedule_versions,public.timetable_slots,public.workload_tracker;
   update public.academic_years set generated_date=null;
 end if;
end $$;
revoke all on function public.reset_school_data(text,text,jsonb) from public,anon;
grant execute on function public.reset_school_data(text,text,jsonb) to authenticated;
commit;
