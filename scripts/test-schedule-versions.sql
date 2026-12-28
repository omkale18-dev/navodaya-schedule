\set ON_ERROR_STOP on
-- Run after migrations on a disposable Postgres test database.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.school_members(user_id,role) values ('00000000-0000-0000-0000-000000000001','admin'),('00000000-0000-0000-0000-000000000002','staff');
insert into public.academic_years(year_label,is_active) values ('TEST-YEAR',true);
select id as year_id from public.academic_years where is_active limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.get_schedule_master(:'year_id') ->> 'revision' as revision \gset
do $$ begin
  if has_function_privilege('authenticated','public.save_schedule_draft(uuid,uuid,text,uuid,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.publish_schedule_draft(uuid,uuid)','EXECUTE')
    or has_table_privilege('authenticated','public.schedule_versions','INSERT')
  then raise exception 'Browser can forge a solver result'; end if;
end $$;
reset role;
set role service_role;
select public.save_schedule_draft(:'year_id','00000000-0000-0000-0000-000000000001',:'revision',null,
  '{"calendar":[{"id":"2026-12-20"},{"id":"2026-12-26"}]}',
  '{"status":"FEASIBLE","assignments":[{"activity":"test"}],"weekly_off":[],"workload":{}}') as version_id \gset
select public.save_schedule_draft(:'year_id','00000000-0000-0000-0000-000000000001',:'revision',null,
  '{"calendar":[{"id":"2026-12-20"},{"id":"2026-12-26"}]}',
  '{"status":"FEASIBLE","assignments":[{"activity":"stale"}],"weekly_off":[],"workload":{}}') as stale_id \gset
select public.publish_schedule_draft(:'version_id','00000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.version',:'version_id',false);
select set_config('test.stale',:'stale_id',false);
select set_config('test.year',:'year_id',false);
set role service_role;
do $$ begin
  begin
    perform public.publish_schedule_draft(current_setting('test.stale')::uuid,'00000000-0000-0000-0000-000000000001');
    raise exception 'Stale draft published';
  exception when others then
    if sqlerrm <> 'A newer schedule was published; regenerate the draft' then raise; end if;
  end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ declare published jsonb; begin
  if exists(select 1 from public.schedule_versions) then raise exception 'Staff can see private draft rows'; end if;
  published := public.get_published_schedule(current_setting('test.year')::uuid);
  if published->>'id' <> current_setting('test.version') or published ? 'snapshot' then raise exception 'Incorrect public version'; end if;
  begin
    perform public.get_schedule_master(current_setting('test.year')::uuid);
    raise exception 'Staff can get private planner inputs';
  exception when others then
    if sqlerrm <> 'Administrator access required' then raise; end if;
  end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.schedule_versions where status='published')<>1 then raise exception 'Invalid publish state'; end if;
  if (select count(*) from public.timetable_slots)<>0 then raise exception 'Legacy timetable changed'; end if;
end $$;
