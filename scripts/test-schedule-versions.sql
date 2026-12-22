\set ON_ERROR_STOP on
-- Run after migrations on a disposable Postgres test database.
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.school_members(user_id,role) values ('00000000-0000-0000-0000-000000000001','admin'),('00000000-0000-0000-0000-000000000002','staff');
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

-- Fresh-install import RPC acceptance, in a rolled-back transaction.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.import_school_data('{
  "teachers":[{"code":"CI-DIR-A","full_name":"Synthetic Directory A","designation":"Test","category":"TGT","subject":"Test A","max_main_periods":30,"max_remedial":4,"max_evening":3},{"code":"CI-DIR-B","full_name":"Synthetic Directory B","designation":"Test","category":"TGT","subject":"Test B","max_main_periods":30,"max_remedial":4,"max_evening":3}],
  "classes":[{"name":"CI-DIR-CLASS","group_type":"Senior","display_order":99}],
  "subjects":[{"name":"CI-DIR-SUBJECT-A","subject_type":"Core","applicable_groups":["Senior"]},{"name":"CI-DIR-SUBJECT-B","subject_type":"Core","applicable_groups":["Senior"]}],
  "mappings":[{"class_name":"CI-DIR-CLASS","subject_name":"CI-DIR-SUBJECT-A","teacher_code":"CI-DIR-A","periods_per_week":2,"parallel_group":"test"},{"class_name":"CI-DIR-CLASS","subject_name":"CI-DIR-SUBJECT-B","teacher_code":"CI-DIR-B","periods_per_week":2,"parallel_group":"test"}]
}'::jsonb);
do $$ begin
  if (select count(*) from public.class_subjects m join public.classes c on c.id=m.class_id where c.name='CI-DIR-CLASS' and m.periods_per_week=2 and jsonb_array_length(m.allocations)=1 and m.allocations->0->>'parallel_group'='test') <> 2 then
    raise exception 'Imported class-subject allocations were not preserved';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin
    perform public.import_school_data('{"teachers":[],"classes":[],"subjects":[],"mappings":[]}'::jsonb);
    raise exception 'Staff imported data';
  exception when others then
    if sqlerrm <> 'Administrator access required' then raise; end if;
  end;
end $$;
rollback;
