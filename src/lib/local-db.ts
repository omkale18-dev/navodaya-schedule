import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
// The deprecated demo store never handles authenticated, versioned schedules.
type TableName = "academic_years" | "teachers" | "classes" | "subjects" |
  "class_subjects" | "timetable_slots" | "workload_tracker";
type Row<T extends TableName> = Tables[T]["Row"];
type Insert<T extends TableName> = Tables[T]["Insert"];
type Update<T extends TableName> = Tables[T]["Update"];

const STORAGE_KEY = "jnv-timetable-local-db-v1";

type LocalDb = {
  academic_years: Row<"academic_years">[];
  teachers: Row<"teachers">[];
  classes: Row<"classes">[];
  subjects: Row<"subjects">[];
  class_subjects: Row<"class_subjects">[];
  timetable_slots: Row<"timetable_slots">[];
  workload_tracker: Row<"workload_tracker">[];
};

const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

const seedTeachers: Row<"teachers">[] = [
  {
    id: "teacher-dnm",
    serial_no: 1,
    code: "DNM",
    full_name: "Mr D N Mane",
    designation: "TGT-English",
    category: "TGT",
    subject: "English",
    max_main_periods: 31,
    max_remedial: 3,
    max_evening: 1,
    is_active: true,
    notes: null,
    created_at: now(),
  },
  {
    id: "teacher-kjz",
    serial_no: 2,
    code: "KJZ",
    full_name: "Mrs K J Zope",
    designation: "TGT-Maths",
    category: "TGT",
    subject: "Mathematics",
    max_main_periods: 32,
    max_remedial: 3,
    max_evening: 1,
    is_active: true,
    notes: null,
    created_at: now(),
  },
  {
    id: "teacher-akp",
    serial_no: 3,
    code: "AKP",
    full_name: "Mrs Amrit Kaur",
    designation: "TGT-Science",
    category: "TGT",
    subject: "Science",
    max_main_periods: 30,
    max_remedial: 3,
    max_evening: 1,
    is_active: true,
    notes: null,
    created_at: now(),
  },
];

const seedClasses: Row<"classes">[] = [
  {
    id: "class-vi-a",
    name: "VI-A",
    group_type: "Junior",
    stream: "General",
    class_teacher_id: "teacher-dnm",
    display_order: 1,
  },
  {
    id: "class-vi-b",
    name: "VI-B",
    group_type: "Junior",
    stream: "General",
    class_teacher_id: "teacher-kjz",
    display_order: 2,
  },
];

const seedSubjects: Row<"subjects">[] = [
  {
    id: "subject-english",
    name: "English",
    subject_type: "Core",
    is_parallel: false,
    parallel_partner_id: null,
    applicable_groups: ["Junior", "Middle", "Senior"],
  },
  {
    id: "subject-maths",
    name: "Mathematics",
    subject_type: "Core",
    is_parallel: false,
    parallel_partner_id: null,
    applicable_groups: ["Junior", "Middle", "Senior"],
  },
  {
    id: "subject-science",
    name: "Science",
    subject_type: "Core",
    is_parallel: false,
    parallel_partner_id: null,
    applicable_groups: ["Junior"],
  },
];

const seedDb = (): LocalDb => ({
  academic_years: [
    {
      id: "year-2025-26",
      year_label: "2025-26",
      is_active: true,
      created_date: now(),
      generated_date: null,
    },
  ],
  teachers: seedTeachers,
  classes: seedClasses,
  subjects: seedSubjects,
  class_subjects: [
    {
      id: "map-vi-a-english",
      class_id: "class-vi-a",
      subject_id: "subject-english",
      teacher_id: "teacher-dnm",
      parallel_teacher_id: null,
      periods_per_week: 6,
    },
    {
      id: "map-vi-a-maths",
      class_id: "class-vi-a",
      subject_id: "subject-maths",
      teacher_id: "teacher-kjz",
      parallel_teacher_id: null,
      periods_per_week: 6,
    },
    {
      id: "map-vi-b-science",
      class_id: "class-vi-b",
      subject_id: "subject-science",
      teacher_id: "teacher-akp",
      parallel_teacher_id: null,
      periods_per_week: 6,
    },
  ],
  timetable_slots: [],
  workload_tracker: [],
});

function loadDb(): LocalDb {
  if (typeof window === "undefined") return seedDb();
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const seeded = seedDb();
    saveDb(seeded);
    return seeded;
  }
  return JSON.parse(raw) as LocalDb;
}

function saveDb(db: LocalDb) {
  if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function withDb<T>(fn: (db: LocalDb) => T): T {
  const db = loadDb();
  const result = fn(db);
  saveDb(db);
  return result;
}

export function isRemoteDataError(error: unknown) {
  // Legacy callers must propagate failures, never switch to demo storage.
  void error;
  return false;
}

export function readLocalTable<T extends TableName>(table: T): Row<T>[] {
  return [...(loadDb()[table] as Row<T>[])];
}

export function insertLocalRow<T extends TableName>(table: T, row: Insert<T>): Row<T> {
  return withDb((db) => {
    const tableRows = db[table] as Row<T>[];
    const next = {
      id: "id" in row && row.id ? row.id : id(String(table)),
      ...row,
    } as Row<T>;
    tableRows.push(next);
    return next;
  });
}

export function updateLocalRow<T extends TableName>(table: T, rowId: string, patch: Update<T>) {
  return withDb((db) => {
    const tableRows = db[table] as Row<T>[];
    const index = tableRows.findIndex((row) => row.id === rowId);
    if (index === -1) throw new Error(`Local ${String(table)} row not found.`);
    tableRows[index] = { ...tableRows[index], ...patch };
    return tableRows[index];
  });
}

export function deleteLocalRow<T extends TableName>(table: T, rowId: string) {
  return withDb((db) => {
    const tableRows = db[table] as Row<T>[];
    const index = tableRows.findIndex((row) => row.id === rowId);
    if (index !== -1) tableRows.splice(index, 1);
  });
}

export function getOrCreateLocalActiveYear() {
  return withDb((db) => {
    const existing = db.academic_years.find((year) => year.is_active);
    if (existing) return existing.id;
    const currentYear = new Date().getFullYear();
    const year = {
      id: id("year"),
      year_label: `${currentYear}-${String((currentYear + 1) % 100).padStart(2, "0")}`,
      is_active: true,
      created_date: now(),
      generated_date: null,
    };
    db.academic_years.push(year);
    return year.id;
  });
}
