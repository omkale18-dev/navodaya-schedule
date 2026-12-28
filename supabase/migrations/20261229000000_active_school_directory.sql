begin;
-- Active school directory: full reviewed imports replace the live roster/curriculum
-- without deleting previous records or saved schedules. Partial imports remain additive.
alter table public.classes add column if not exists is_active boolean not null default true;
alter table public.subjects add column if not exists is_active boolean not null default true;

create or replace function public.schedule_master_data() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'teachers', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.teachers t where t.is_active),'[]'::jsonb),
    'classes', coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from public.classes c where c.is_active),'[]'::jsonb),
    'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.id) from public.subjects s where s.is_active),'[]'::jsonb),
    'mappings', coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from public.class_subjects m
       join public.classes c on c.id=m.class_id and c.is_active
       join public.subjects s on s.id=m.subject_id and s.is_active),'[]'::jsonb)
  )
$$;
revoke all on function public.schedule_master_data() from public, anon, authenticated;

alter table public.class_subjects add column if not exists allocations jsonb not null default '[]'::jsonb;
create or replace function public.import_school_data(draft jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r jsonb; tid uuid; cid uuid; sid uuid;
reviewed boolean := coalesce((draft->>'replace_curriculum')::boolean,false);
begin
if public.school_role() is distinct from 'admin' then raise exception 'Administrator access required'; end if;
foreach r in array array[draft->'teachers',draft->'classes',draft->'subjects',draft->'mappings'] loop
if jsonb_typeof(r) is distinct from 'array' then raise exception 'Invalid import arrays'; end if;
end loop;
if reviewed then
  lock table public.teachers, public.classes, public.subjects, public.class_subjects in share row exclusive mode;
  if jsonb_array_length(draft->'classes')=0 or jsonb_array_length(draft->'teachers')=0 or jsonb_array_length(draft->'mappings')=0 then raise exception 'Review requires a complete roster and curriculum'; end if;
  if exists(select 1 from jsonb_array_elements(draft->'classes') c where not exists(select 1 from jsonb_array_elements(draft->'mappings') m where m->>'class_name'=c->>'name')) then raise exception 'Class without reviewed curriculum'; end if;
  if exists(select 1 from jsonb_array_elements(draft->'mappings') m where not exists(select 1 from jsonb_array_elements(draft->'classes') c where c->>'name'=m->>'class_name')) then raise exception 'Mapping outside reviewed classes'; end if;
  if exists(select 1 from jsonb_array_elements(draft->'mappings') m where not exists(select 1 from jsonb_array_elements(draft->'subjects') s where s->>'name'=m->>'subject_name')) then raise exception 'Mapping outside reviewed subjects'; end if;
end if;
if exists(select 1 from jsonb_array_elements(draft->'mappings') m group by m->>'class_name',m->>'subject_name',m->>'teacher_code',case when reviewed then coalesce(m->>'source_code','') else '' end,coalesce(m->>'parallel_group','') having count(*)>1) then raise exception 'Duplicate teacher allocation'; end if;
if exists(
select 1 from (
select m->>'class_name' c,m->>'parallel_group' g,m->>'subject_name' s,sum((m->>'periods_per_week')::int) n
from jsonb_array_elements(draft->'mappings') m where coalesce(m->>'parallel_group','')<>'' group by 1,2,3
) x group by c,g having count(*)<2 or min(n)<>max(n)
) then raise exception 'Incomplete or unequal parallel group'; end if;
for r in select value from jsonb_array_elements(draft->'teachers') loop
if coalesce(trim(r->>'code'),'')='' or coalesce(trim(r->>'full_name'),'')='' then raise exception 'Teacher code and name required'; end if;
if (r->>'max_main_periods')::int < 0 or (r->>'max_remedial')::int < 0 or (r->>'max_evening')::int < 0 then raise exception 'Negative workload'; end if;
insert into public.teachers(code,full_name,designation,category,subject,max_main_periods,max_remedial,max_evening,is_active,serial_no,notes)
values(r->>'code',r->>'full_name',r->>'designation',(r->>'category')::public.teacher_category,r->>'subject',(r->>'max_main_periods')::int,(r->>'max_remedial')::int,(r->>'max_evening')::int,coalesce((r->>'is_active')::boolean,true),(r->>'serial_no')::int,r->>'notes')
on conflict(code) do update set full_name=excluded.full_name,designation=excluded.designation,category=excluded.category,subject=excluded.subject,max_main_periods=excluded.max_main_periods,max_remedial=excluded.max_remedial,max_evening=excluded.max_evening,is_active=excluded.is_active,serial_no=excluded.serial_no,notes=excluded.notes;
end loop;
for r in select value from jsonb_array_elements(draft->'subjects') loop
insert into public.subjects(name,subject_type,is_parallel,applicable_groups)
values(r->>'name',(r->>'subject_type')::public.subject_type,coalesce((r->>'is_parallel')::boolean,false),array(select jsonb_array_elements_text(r->'applicable_groups')))
on conflict(name) do update set subject_type=excluded.subject_type,is_parallel=excluded.is_parallel,applicable_groups=excluded.applicable_groups,is_active=true;
end loop;
for r in select value from jsonb_array_elements(draft->'classes') loop
tid:=null;
if nullif(r->>'class_teacher_code','') is not null then
select id into tid from public.teachers where code=r->>'class_teacher_code';
if tid is null then raise exception 'Unknown class teacher: %',r->>'class_teacher_code'; end if;
elsif nullif(r->>'class_teacher_name','') is not null then raise exception 'Unresolved class teacher: %',r->>'class_teacher_name';
end if;
insert into public.classes(name,group_type,stream,display_order,class_teacher_id)
values(r->>'name',(r->>'group_type')::public.class_group,coalesce(r->>'stream','General'),coalesce((r->>'display_order')::int,0),tid)
on conflict(name) do update set group_type=excluded.group_type,stream=excluded.stream,display_order=excluded.display_order,is_active=true,class_teacher_id=case when reviewed and excluded.class_teacher_id is null then public.classes.class_teacher_id else excluded.class_teacher_id end;
end loop;
for r in select value from jsonb_array_elements(draft->'mappings') loop
select id into tid from public.teachers where code=r->>'teacher_code';
select id into cid from public.classes where name=r->>'class_name';
select id into sid from public.subjects where name=r->>'subject_name';
if cid is null or sid is null then raise exception 'Unresolved class or subject'; end if;
if tid is null then
  if not reviewed or r->>'teacher_code' is not null or jsonb_typeof(r->'candidate_teacher_codes') is distinct from 'array' then raise exception 'Unresolved assignment'; end if;
  if jsonb_array_length(r->'candidate_teacher_codes')=0 or exists(
    select 1 from jsonb_array_elements_text(r->'candidate_teacher_codes') as pool(code)
    where not exists(select 1 from public.teachers t where t.code=pool.code and t.is_active)
       or not exists(select 1 from jsonb_array_elements(draft->'teachers') x where x->>'code'=pool.code)
  ) then raise exception 'No reviewed eligible teacher pool'; end if;
elsif reviewed and not exists(select 1 from jsonb_array_elements(draft->'teachers') x where x->>'code'=r->>'teacher_code') then raise exception 'Teacher outside reviewed roster';
end if;
if (r->>'periods_per_week')::int is null or (r->>'periods_per_week')::int<1 then raise exception 'Invalid periods: %',r; end if;
if reviewed and r->'daily_pattern' is not null and r->'daily_pattern' <> 'null'::jsonb then
  if jsonb_typeof(r->'daily_pattern') <> 'object'
     or jsonb_typeof(r->'daily_pattern'->'days') is distinct from 'number'
     or coalesce(r->'daily_pattern'->>'days','') <> '6'
     or (r->'daily_pattern' ? 'reference_period' and (jsonb_typeof(r->'daily_pattern'->'reference_period') is distinct from 'number' or coalesce(r->'daily_pattern'->>'reference_period','') !~ '^[1-8]$'))
  then raise exception 'Invalid daily subject pattern'; end if;
end if;

end loop;
if reviewed then
  -- Replace only the curricula explicitly present in the reviewed workbook.
  delete from public.class_subjects m using public.classes c where m.class_id=c.id and exists(select 1 from jsonb_array_elements(draft->'classes') x where x->>'name'=c.name);
  if coalesce((draft->>'use_uploaded_roster')::boolean,false) then
    update public.teachers t set is_active=false where t.is_active and not exists(select 1 from jsonb_array_elements(draft->'teachers') x where x->>'code'=t.code);
    update public.classes c set is_active=false where c.is_active and not exists(select 1 from jsonb_array_elements(draft->'classes') x where x->>'name'=c.name);
    update public.subjects s set is_active=false where s.is_active and not exists(select 1 from jsonb_array_elements(draft->'subjects') x where x->>'name'=s.name);
    update public.classes c set class_teacher_id=null where c.is_active and exists(select 1 from public.teachers t where t.id=c.class_teacher_id and not t.is_active);
  end if;
end if;
-- One aggregate row per class/subject; every teacher allocation is retained.
insert into public.class_subjects(class_id,subject_id,teacher_id,periods_per_week,allocations)
select c.id,s.id,
case when count(t.id)=count(*) and count(distinct t.id)=1 then (array_agg(t.id))[1] else null end,
sum((m->>'periods_per_week')::int)::int,
jsonb_agg(jsonb_build_object('teacher_id',t.id,'teacher_code',t.code,'periods_per_week',(m->>'periods_per_week')::int,'parallel_group',coalesce(m->>'parallel_group',''),
  'source',case when reviewed then 'reviewed_excel' else null end,
  'source_code',m->>'source_code',
  'daily_pattern',case when reviewed then m->'daily_pattern' else null end,
  'candidate_teacher_ids',case when reviewed and t.id is null then
    (select jsonb_agg(p.id order by p.id) from public.teachers p where p.code in (select jsonb_array_elements_text(m->'candidate_teacher_codes')))
    else '[]'::jsonb end) order by t.code,coalesce(m->>'parallel_group',''))
from jsonb_array_elements(draft->'mappings') m
join public.classes c on c.name=m->>'class_name'
join public.subjects s on s.name=m->>'subject_name'
left join public.teachers t on t.code=m->>'teacher_code'
group by c.id,s.id
on conflict(class_id,subject_id) do update set teacher_id=excluded.teacher_id,periods_per_week=excluded.periods_per_week,allocations=excluded.allocations,parallel_teacher_id=null;
return jsonb_build_object('teachers',jsonb_array_length(draft->'teachers'),'classes',jsonb_array_length(draft->'classes'),'subjects',jsonb_array_length(draft->'subjects'),'mappings',jsonb_array_length(draft->'mappings'),'warnings',coalesce(draft->'warnings','[]'::jsonb));
end $$;
revoke all on function public.import_school_data(jsonb) from public,anon;
grant execute on function public.import_school_data(jsonb) to authenticated;


commit;
