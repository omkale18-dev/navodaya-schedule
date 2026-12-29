\set ON_ERROR_STOP on
-- Runs last on disposable CI database. Roll back all test changes.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
 begin perform public.export_school_backup(); raise exception 'Staff backup unexpectedly allowed';
 exception when others then if sqlerrm<>'Administrator access required' then raise; end if; end;
 begin perform public.reset_school_data('school','RESET SCHOOL','{}'); raise exception 'Staff reset unexpectedly allowed';
 exception when others then if sqlerrm<>'Administrator access required' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ declare b jsonb; begin
 b:=public.export_school_backup();
 if b->>'format'<>'campusora-school-backup-v1' or b->'data' ? 'school_members' then raise exception 'Invalid backup format'; end if;
 begin perform public.reset_school_data('school','wrong',b); raise exception 'Wrong confirmation accepted';
 exception when others then if sqlerrm<>'Invalid reset confirmation' then raise; end if; end;
 begin perform public.reset_school_data('school','RESET SCHOOL','{}'); raise exception 'Stale backup accepted';
 exception when others then if sqlerrm<>'School data changed; download a fresh backup before resetting' then raise; end if; end;
 perform public.reset_school_data('schedules','CLEAR SCHEDULES',b);
 if exists(select 1 from public.schedule_versions) then raise exception 'Schedule reset incomplete'; end if;
 if (select count(*) from public.teachers)<>jsonb_array_length(b->'data'->'teachers') then raise exception 'Schedule reset removed teachers'; end if;
 perform public.reset_school_data('school','RESET SCHOOL',public.export_school_backup());
 if exists(select 1 from public.teachers) or exists(select 1 from public.classes) or exists(select 1 from public.academic_years) then raise exception 'School reset incomplete'; end if;
 if public.school_role() is distinct from 'admin' then raise exception 'Admin account lost'; end if;
end $$;
reset role;
do $$ begin if (select count(*) from public.school_members)<2 then raise exception 'Membership lost'; end if; end $$;
rollback;
