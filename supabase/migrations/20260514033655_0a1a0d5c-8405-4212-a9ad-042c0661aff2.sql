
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

-- ============== SEED DATA ==============

-- Default academic year
insert into public.academic_years (year_label, is_active) values ('2025-26', true);

-- Teachers (34)
insert into public.teachers (serial_no, code, full_name, designation, category, subject, max_main_periods, max_remedial, max_evening) values
(1,'AJA','Mrs Ancy A J','PRINCIPAL','Admin','Chemistry+Science',6,0,0),
(2,'VP','Mr Sachin Kadlag','VICE PRINCIPAL','Admin','Science+Counselor',8,0,0),
(3,'APS','Mr A P Singh','PGT-Geography','PGT','Social Science',24,4,0),
(4,'UPT','Mr U P Tote','PGT-Economics','PGT','Economics',26,2,2),
(5,'NKS','Mr N K Sibi','PGT-Accountancy','PGT','Accountancy+BS',32,3,0),
(6,'ST','Mrs Suneta Tellagavi','PGT-Biology','PGT','Biology',28,3,1),
(7,'RST','Dr R S Thakare','PGT-Maths','PGT','Mathematics',28,4,0),
(8,'HP','Mr/Mrs HP','PGT-Hindi','PGT','Hindi',28,0,4),
(9,'RW','Mr Rohit Walia','PGT-Physics','PGT','Physics',31,3,0),
(10,'SS','Mr Sandip Singh','PGT-Chemistry','PGT','Chemistry',31,3,0),
(11,'MBB','Mr Mohan Bagle','PGT-English','PGT','English',32,3,0),
(12,'GJ','Mr George Joseph','TGT-English','TGT','English',31,4,0),
(13,'DNM','Mr D N Mane','TGT-English','TGT','English',31,3,1),
(14,'NSK','Mrs Nilambari Khaire','TGT-Hindi','TGT','Hindi',30,1,3),
(15,'EUT','Mrs Vaishali Daigude','TGT-Hindi','TGT','Hindi',23,1,3),
(16,'SKK','Mr Sachin Kalnar','TGT-Marathi','TGT','Marathi',25,3,1),
(17,'PMK','Mr Prasad Kamble','TGT-Marathi','TGT','Marathi',26,2,2),
(18,'JFK','Mr J F Kharage','TGT-Maths','TGT','Mathematics',32,3,1),
(19,'KJZ','Mrs K J Zope','TGT-Maths','TGT','Mathematics',32,3,1),
(20,'AKP','Mrs Amrit Kaur','TGT-Science','TGT','Science',30,3,1),
(21,'MTA','Mr M T Ambekar','TGT-Social Sci','TGT','Social Science',30,3,0),
(22,'JBP','Mr Jaydeep Patil','PET-Male','Special','PE+Yoga',16,1,3),
(23,'NRG','Mrs Nilima Gawande','PET-Female','Special','PE+Yoga',14,1,3),
(24,'HSG','Mrs Hemlata Ghogaliya','Music Teacher','Special','Music',16,3,1),
(25,'AHD','Mr Anant Dive','Librarian','Special','Library',26,3,1),
(26,'PPH','Mr Prashant Hardas','Art Teacher','Special','Art+Skill',18,4,0),
(27,'BDS','Mr B D Suryawanshi','SUPW Teacher','Special','SUPW+WE+Agri',28,1,3),
(28,'MNS','Mr M N Salunkhe','SUPW Teacher','Special','SUPW+WE',16,0,0),
(29,'BTC','Mrs Bhagyashree Chamle','TGT-Comp Sci','Special','Computer+Skill',26,2,2),
(30,'SK','Mr Sachin Kumar','German Teacher','Special','German Language',12,0,4),
(31,'PVK','Mrs Padmini Kadam','Counselor-F','Special','Counseling',1,0,3),
(32,'GT','Mr Ganesh Tambe','Counselor-M','Special','Counseling',1,0,2),
(33,'KGK','Mrs/Mr KGK','Staff Nurse','Special','Health Check',8,0,0),
(34,'SMW','Mr/Mrs SMW','TGT-Marathi','TGT','Marathi',26,2,2);

-- Classes (14)
insert into public.classes (name, group_type, stream, display_order) values
('VI-A','Junior','General',1),('VI-B','Junior','General',2),
('VII-A','Junior','General',3),('VII-B','Junior','General',4),
('VIII-A','Junior','General',5),('VIII-B','Junior','General',6),
('IX-A','Middle','General',7),('IX-B','Middle','General',8),
('X-A','Middle','General',9),('X-B','Middle','General',10),
('XI-SCI','Senior','Science',11),('XI-COM','Senior','Commerce',12),
('XII-SCI','Senior','Science',13),('XII-COM','Senior','Commerce',14);

-- Subjects catalog
insert into public.subjects (name, subject_type, is_parallel, applicable_groups) values
('English','Core',false,'{Junior,Middle,Senior}'),
('Hindi','Core',false,'{Junior,Middle,Senior}'),
('Marathi','Core',false,'{Junior,Middle}'),
('Mathematics','Core',false,'{Junior,Middle,Senior}'),
('Science','Core',false,'{Junior}'),
('Social Science','Core',false,'{Junior,Middle}'),
('Biology','Core',false,'{Middle,Senior}'),
('Physics','Core',false,'{Middle,Senior}'),
('Chemistry','Core',false,'{Middle,Senior}'),
('Economics','Core',false,'{Middle,Senior}'),
('Accountancy','Core',false,'{Senior}'),
('Business Studies','Core',false,'{Senior}'),
('Hindi (Local)','Core',false,'{Middle}'),
('Hindi (Migration)','Core',false,'{Middle}'),
('Marathi (Local)','Core',false,'{Middle}'),
('Marathi (Migration)','Core',false,'{Middle}'),
('Computer','Special',false,'{Junior,Middle,Senior}'),
('German','Special',false,'{Junior}'),
('Art','Special',false,'{Junior,Middle}'),
('Music','Special',false,'{Junior,Middle}'),
('PE','Special',false,'{Junior,Middle}'),
('Library','Special',false,'{Junior,Middle,Senior}'),
('SUPW','Special',false,'{Junior,Middle,Senior}'),
('Skill/IT','Special',false,'{Junior}'),
('Health Check','Special',false,'{Middle}'),
('Agriculture','Special',false,'{Middle,Senior}'),
('Counseling','Special',false,'{Middle,Senior}'),
('Yoga','Special',false,'{Senior}'),
('WE','Special',false,'{Senior}'),
('Phy/Chem Practical','Parallel',true,'{Senior}'),
('Bio/PE','Parallel',true,'{Senior}'),
('Maths/Hindi','Parallel',true,'{Senior}');
