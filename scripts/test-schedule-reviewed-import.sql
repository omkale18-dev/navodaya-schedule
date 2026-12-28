-- Run after the schedule-version fixture has installed the admin and staff.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ declare d jsonb; cid uuid; sid uuid; mid uuid; begin
  d := '{"teachers":[{"code":"TEST-A","full_name":"Sample A","designation":"TGT","category":"TGT","subject":"Test Math","max_main_periods":36,"max_remedial":5,"max_evening":4},{"code":"TEST-B","full_name":"Sample B","designation":"TGT","category":"TGT","subject":"Test Hindi","max_main_periods":36,"max_remedial":5,"max_evening":4}],"classes":[{"name":"TEST-CLASS","group_type":"Junior"}],"subjects":[{"name":"Test Math","subject_type":"Core","applicable_groups":["Junior"]},{"name":"Test Hindi","subject_type":"Core","applicable_groups":["Junior"]}],"mappings":[{"class_name":"TEST-CLASS","subject_name":"Test Math","teacher_code":"TEST-A","periods_per_week":2}]}';
  perform public.import_school_data(d);
  select id into cid from public.classes where name='TEST-CLASS';
  select id into sid from public.subjects where name='Test Math';
  select id into mid from public.class_subjects where class_id=cid and subject_id=sid;
  if mid is null then raise exception 'Legacy import failed'; end if;
  d := jsonb_set(d,'{mappings}','[{"class_name":"TEST-CLASS","subject_name":"Test Hindi","teacher_code":null,"source_code":"OLD","candidate_teacher_codes":["TEST-B"],"periods_per_week":6,"daily_pattern":{"days":6,"reference_period":3}}]') || '{"replace_curriculum":true}';
  perform public.import_school_data(d);
  if exists(select 1 from public.class_subjects where class_id=cid and subject_id=sid) then raise exception 'Obsolete mapping retained'; end if;
  if not exists(select 1 from public.class_subjects m join public.subjects s on s.id=m.subject_id where m.class_id=cid and s.name='Test Hindi' and m.periods_per_week=6 and m.teacher_id is null and m.allocations->0->>'source'='reviewed_excel' and jsonb_array_length(m.allocations->0->'candidate_teacher_ids')=1 and m.allocations->0->'daily_pattern'='{"days":6,"reference_period":3}'::jsonb) then raise exception 'Reviewed pool missing'; end if;
  begin
    perform public.import_school_data(jsonb_set(d,'{mappings,0,candidate_teacher_codes}','["NOT-STAFF"]'));
    raise exception 'Unknown pool accepted';
  exception when others then
    if sqlerrm <> 'No reviewed eligible teacher pool' then raise; end if;
  end;
  if not exists(select 1 from public.class_subjects where class_id=cid and periods_per_week=6) then raise exception 'Failed import changed existing curriculum'; end if;
  -- A complete reviewed import is authoritative for new plans, not destructive.
  insert into public.classes(name,group_type) values ('OLD-CLASS','Junior');
  insert into public.subjects(name,subject_type) values ('OLD SUBJECT','Core');
  insert into public.teachers(code,full_name,designation,category,subject) values ('OLD-STAFF','Old staff','TGT','TGT','OLD SUBJECT');
  perform public.import_school_data(d || '{"use_uploaded_roster":true}');
  if exists(select 1 from public.classes where name='OLD-CLASS' and is_active)
    or exists(select 1 from public.subjects where name='OLD SUBJECT' and is_active)
    or exists(select 1 from public.teachers where code='OLD-STAFF' and is_active)
  then raise exception 'Non-imported records retained as active'; end if;
  if not exists(select 1 from public.classes where name='OLD-CLASS') then raise exception 'Archived record was deleted'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  begin
    perform public.import_school_data('{}');
    raise exception 'Staff import accepted';
  exception when others then
    if sqlerrm <> 'Administrator access required' then raise; end if;
  end;
end $$;
rollback;
