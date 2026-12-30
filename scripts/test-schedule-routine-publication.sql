-- The archived regular pattern must remain visible to staff through the active
-- dated operations version, without exposing either private snapshot.
begin;
select id as year_id from public.academic_years where is_active limit 1 \gset
select id as prev_id from public.schedule_versions where academic_year_id=:'year_id' and status='published' \gset
select set_config('test.year',:'year_id',true);
select set_config('test.version',:'prev_id',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.get_schedule_master(current_setting('test.year')::uuid)->>'revision' as revision \gset
reset role;
set local role service_role;
select public.save_schedule_draft(
  current_setting('test.year')::uuid,'00000000-0000-0000-0000-000000000001',
  :'revision',current_setting('test.version')::uuid,
  '{"planning_mode":"routine","calendar":[{"id":"2026-12-21"},{"id":"2026-12-26"}]}',
  '{"status":"FEASIBLE","schedule_kind":"routine","assignments":[{"activity":"regular"}],"weekly_off":[],"workload":{}}') as routine_id \gset
select public.publish_schedule_draft(:'routine_id','00000000-0000-0000-0000-000000000001');
select public.save_schedule_draft(
  current_setting('test.year')::uuid,'00000000-0000-0000-0000-000000000001',
  :'revision',:'routine_id',
  jsonb_build_object('planning_mode','operations','routine_id',:'routine_id','calendar','[{"id":"2027-04-04"},{"id":"2027-04-10"}]'::jsonb),
  '{"status":"FEASIBLE","schedule_kind":"operations","assignments":[{"activity":"dated"}],"weekly_off":[],"workload":{}}') as operations_id \gset
select public.publish_schedule_draft(:'operations_id','00000000-0000-0000-0000-000000000001');
-- May 2027 takes six complete Sunday–Saturday weeks (42 days).
select public.save_schedule_draft(
  current_setting('test.year')::uuid,'00000000-0000-0000-0000-000000000001',
  :'revision',:'operations_id',
  jsonb_build_object('planning_mode','operations','operations_month','2027-05','routine_id',:'routine_id',
    'calendar',(select jsonb_agg(jsonb_build_object('id',d::date)) from generate_series('2027-04-25'::date,'2027-06-05'::date,'1 day') d)),
  '{"status":"FEASIBLE","schedule_kind":"operations","operations_month":"2027-05","assignments":[{"activity":"monthly"}],"weekly_off":[],"workload":{}}') as operations_id \gset
select public.publish_schedule_draft(:'operations_id','00000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.routine',:'routine_id',true);
select set_config('test.operations',:'operations_id',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ declare v jsonb; begin
 v:=public.get_published_schedule(current_setting('test.year')::uuid);
 if v->>'id' is distinct from current_setting('test.operations') or v->'routine'->>'id' is distinct from current_setting('test.routine')
 or v ? 'snapshot' or v->'routine' ? 'snapshot' then raise exception 'Routine projection invalid'; end if;
 if v->'result'->>'operations_month' is distinct from '2027-05' or v->>'horizon_start' is distinct from '2027-04-25' or v->>'horizon_end' is distinct from '2027-06-05' then raise exception 'Monthly projection invalid'; end if;
 if v->'routine'->'result'->>'schedule_kind' is distinct from 'routine' then raise exception 'Wrong regular timetable'; end if;
 if exists(select 1 from public.schedule_versions) then raise exception 'Staff can see private schedule versions'; end if;
end $$;
rollback;
