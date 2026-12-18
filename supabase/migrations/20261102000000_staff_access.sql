begin;

create table public.school_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'staff')),
  created_at timestamptz not null default now()
);
alter table public.school_members enable row level security;
revoke all on public.school_members from anon, authenticated;

-- Membership is provisioned only by the project owner through the SQL editor.
create function public.school_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.school_members where user_id = (select auth.uid()) $$;
revoke all on function public.school_role() from public, anon;
grant execute on function public.school_role() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['academic_years','teachers','classes','subjects','class_subjects','timetable_slots','workload_tracker']
  loop
    execute format('drop policy if exists open_all_select on public.%I', t);
    execute format('drop policy if exists open_all_insert on public.%I', t);
    execute format('drop policy if exists open_all_update on public.%I', t);
    execute format('drop policy if exists open_all_delete on public.%I', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select public.school_role()) in (''admin'', ''staff''))', t);
    execute format('create policy admin_insert on public.%I for insert to authenticated with check ((select public.school_role()) = ''admin'')', t);
    execute format('create policy admin_update on public.%I for update to authenticated using ((select public.school_role()) = ''admin'') with check ((select public.school_role()) = ''admin'')', t);
    execute format('create policy admin_delete on public.%I for delete to authenticated using ((select public.school_role()) = ''admin'')', t);
  end loop;
end $$;
commit;
