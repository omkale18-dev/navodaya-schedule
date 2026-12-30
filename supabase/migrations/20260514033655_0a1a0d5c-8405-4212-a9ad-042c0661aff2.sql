
-- Enums
create type public.teacher_category as enum ('TGT','PGT','Special','Admin');
create type public.class_group as enum ('Junior','Middle','Senior');
create type public.subject_type as enum ('Core','Special','Parallel');
create type public.slot_kind as enum ('main','remedial','evening');
create type public.day_of_week as enum ('MON','TUE','WED','THU','FRI','SAT');

-- Academic years
create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  year_label text not null unique,
  is_active boolean not null default false,
  created_date timestamptz not null default now(),
  generated_date timestamptz
);

-- Teachers
create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  serial_no int,
  code text not null unique,
  full_name text not null,
  designation text not null,
  category public.teacher_category not null default 'TGT',
  subject text not null,
  max_main_periods int not null default 0,
  max_remedial int not null default 0,
  max_evening int not null default 0,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

-- Classes
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  group_type public.class_group not null,
  stream text not null default 'General',
  class_teacher_id uuid references public.teachers(id) on delete set null,
  display_order int not null default 0
);

-- Subjects (catalog)
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  subject_type public.subject_type not null default 'Core',
  is_parallel boolean not null default false,
  parallel_partner_id uuid references public.subjects(id) on delete set null,
  applicable_groups text[] not null default '{}'
);

-- Class -> Subject assignment with periods/week and primary teacher
create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete set null,
  parallel_teacher_id uuid references public.teachers(id) on delete set null,
  periods_per_week int not null default 1,
  unique (class_id, subject_id)
);

-- Generated timetable slots
create table public.timetable_slots (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  day public.day_of_week not null,
  period_number int not null,
  subject_id uuid references public.subjects(id) on delete set null,
  teacher_id uuid references public.teachers(id) on delete set null,
  parallel_teacher_id uuid references public.teachers(id) on delete set null,
  slot_type public.slot_kind not null default 'main',
  is_break boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);
create index on public.timetable_slots (academic_year_id, class_id, day, period_number);
create index on public.timetable_slots (academic_year_id, teacher_id, day, period_number);

-- Workload tracker
create table public.workload_tracker (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  main_used int not null default 0,
  remedial_used int not null default 0,
  evening_used int not null default 0,
  unique (academic_year_id, teacher_id)
);

-- Permissive RLS for internal tool
alter table public.academic_years enable row level security;
alter table public.teachers enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.class_subjects enable row level security;
alter table public.timetable_slots enable row level security;
alter table public.workload_tracker enable row level security;

do $$
declare t text;
begin
  for t in select unnest(array['academic_years','teachers','classes','subjects','class_subjects','timetable_slots','workload_tracker'])
  loop
    execute format('create policy "open_all_select" on public.%I for select using (true);', t);
    execute format('create policy "open_all_insert" on public.%I for insert with check (true);', t);
    execute format('create policy "open_all_update" on public.%I for update using (true) with check (true);', t);
    execute format('create policy "open_all_delete" on public.%I for delete using (true);', t);
  end loop;
end$$;

-- School records are supplied by the reviewed Excel import, never by schema setup.
