// Constraint-based timetable generator for JNV Satara
// Greedy CSP with random restarts + per-day subject cap.

export const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
export type Day = (typeof DAYS)[number];
export const PERIODS_PER_DAY = 8;
export const TOTAL_SLOTS = DAYS.length * PERIODS_PER_DAY; // 48

export type Teacher = {
  id: string;
  code: string;
  full_name: string;
  subject: string;
  designation: string;
  category: string;
  max_main_periods: number;
  max_remedial: number;
  max_evening: number;
};
export type ClassRow = {
  id: string;
  name: string;
  group_type: "Junior" | "Middle" | "Senior";
  stream: string;
  display_order: number;
};
export type Subject = {
  id: string;
  name: string;
  subject_type: string;
  applicable_groups: string[];
};
export type ClassSubject = {
  class_id: string;
  subject_id: string;
  teacher_id: string | null;
  parallel_teacher_id?: string | null;
  periods_per_week: number;
};

// Curriculum: periods/week per group. Adjusted to total 48.
const CURRICULUM: Record<string, Record<string, number>> = {
  Junior: {
    English: 6,
    Hindi: 5,
    Marathi: 4,
    Mathematics: 6,
    Science: 6,
    "Social Science": 5,
    Computer: 2,
    Art: 2,
    Music: 2,
    PE: 3,
    Library: 1,
    SUPW: 1,
    German: 2,
    "Skill/IT": 1,
    Yoga: 0,
    "Health Check": 2,
  },
  Middle: {
    English: 6,
    Hindi: 4,
    Mathematics: 6,
    Science: 0,
    Physics: 3,
    Chemistry: 3,
    Biology: 3,
    "Social Science": 5,
    Economics: 2,
    Computer: 2,
    Art: 2,
    Music: 2,
    PE: 3,
    Library: 1,
    SUPW: 1,
    Agriculture: 1,
    "Health Check": 2,
    Counseling: 2,
  },
  Senior: {
    English: 6,
    Hindi: 4,
    Mathematics: 6,
    Physics: 5,
    Chemistry: 5,
    Biology: 4,
    Economics: 4,
    Accountancy: 4,
    "Business Studies": 3,
    Computer: 2,
    Library: 1,
    SUPW: 1,
    WE: 1,
    Yoga: 1,
    Counseling: 1,
  },
};

export type SlotAssignment = {
  class_id: string | null;
  day: Day;
  period_number: number;
  subject_id: string | null;
  teacher_id: string | null;
  slot_type: "main" | "remedial" | "evening";
  is_break: boolean;
  notes?: string | null;
  parallel_teacher_id?: string | null;
};

export type GenerateResult = {
  slots: SlotAssignment[];
  unassigned: { class_id: string; day: Day; period: number; reason: string }[];
  workload: Record<string, { main: number; remedial: number; evening: number }>;
  log: string[];
};

function findTeacherForSubject(
  subjectName: string,
  teachers: Teacher[],
  group: string,
): Teacher | null {
  const sLower = subjectName.toLowerCase();
  // Strict match: teacher.subject contains subject name
  const matches = teachers.filter((t) => {
    const tsub = t.subject.toLowerCase();
    if (sLower === "english") return tsub.includes("english");
    if (sLower === "hindi") return tsub.includes("hindi");
    if (sLower === "marathi") return tsub.includes("marathi");
    if (sLower === "mathematics") return tsub.includes("math");
    if (sLower === "science") return tsub === "science" || tsub.includes("science");
    if (sLower === "physics") return tsub.includes("physics");
    if (sLower === "chemistry") return tsub.includes("chemistry");
    if (sLower === "biology") return tsub.includes("biology");
    if (sLower === "social science") return tsub.includes("social");
    if (sLower === "economics") return tsub.includes("economics");
    if (sLower === "accountancy") return tsub.includes("accountancy");
    if (sLower === "business studies") return tsub.includes("business") || tsub.includes("bs");
    if (sLower === "computer") return tsub.includes("computer");
    if (sLower === "art") return tsub.includes("art");
    if (sLower === "music") return tsub.includes("music");
    if (sLower === "pe" || sLower === "yoga") return tsub.includes("pe") || tsub.includes("yoga");
    if (sLower === "library") return tsub.includes("library");
    if (sLower === "supw" || sLower === "we") return tsub.includes("supw") || tsub.includes("we");
    if (sLower === "german") return tsub.includes("german");
    if (sLower === "counseling") return tsub.includes("counsel");
    if (sLower === "health check") return tsub.includes("health");
    if (sLower === "agriculture") return tsub.includes("agri");
    if (sLower === "skill/it") return tsub.includes("skill") || tsub.includes("computer");
    return tsub.includes(sLower);
  });
  // Prefer category aligning with group
  if (group === "Senior") {
    const pgt = matches.find((t) => t.category === "PGT");
    if (pgt) return pgt;
  }
  if (group === "Junior" || group === "Middle") {
    const tgt = matches.find((t) => t.category === "TGT");
    if (tgt) return tgt;
  }
  return matches[0] || null;
}

// Build per-class queue of (subject, teacher) units
function buildClassQueue(
  cls: ClassRow,
  teachers: Teacher[],
  subjects: Subject[],
  classSubjects: ClassSubject[] = [],
): {
  units: { subject: Subject; teacher: Teacher | null; subject_name: string }[];
  missing: string[];
} {
  const units: { subject: Subject; teacher: Teacher | null; subject_name: string }[] = [];
  const missing: string[] = [];
  const mapped = classSubjects.filter((row) => row.class_id === cls.id);
  const entries =
    mapped.length > 0
      ? mapped.map((row) => {
          const subject = subjects.find((s) => s.id === row.subject_id);
          const teacher = row.teacher_id
            ? (teachers.find((t) => t.id === row.teacher_id) ?? null)
            : null;
          return {
            name: subject?.name ?? "Unknown",
            count: row.periods_per_week,
            subject,
            teacher,
            source: "mapping",
          };
        })
      : Object.entries(CURRICULUM[cls.group_type] || {}).map(([name, count]) => ({
          name,
          count,
          subject: subjects.find((s) => s.name === name),
          teacher: null,
          source: "curriculum",
        }));

  for (const entry of entries) {
    const { name, count } = entry;
    if (count === 0) continue;
    const subj = entry.subject;
    if (!subj) {
      missing.push(`Subject not found: ${name}`);
      continue;
    }
    const teacher = entry.teacher ?? findTeacherForSubject(name, teachers, cls.group_type);
    if (!teacher) missing.push(`No teacher for ${name} (${cls.name})`);
    for (let i = 0; i < count; i++) {
      units.push({ subject: subj, teacher, subject_name: name });
    }
  }
  // Pad / trim to 48
  while (units.length < TOTAL_SLOTS) {
    const lib = subjects.find((s) => s.name === "Library");
    const libT = lib ? findTeacherForSubject("Library", teachers, cls.group_type) : null;
    if (lib) units.push({ subject: lib, teacher: libT, subject_name: "Library" });
    else break;
  }
  if (units.length > TOTAL_SLOTS) units.length = TOTAL_SLOTS;
  return { units, missing };
}

function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Simple seeded RNG
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function generateTimetable(
  classes: ClassRow[],
  teachers: Teacher[],
  subjects: Subject[],
  opts: { seed?: number; attempts?: number; classSubjects?: ClassSubject[] } = {},
): GenerateResult {
  const log: string[] = [];
  const queues = new Map<string, ReturnType<typeof buildClassQueue>>();
  for (const c of classes) {
    const q = buildClassQueue(c, teachers, subjects, opts.classSubjects ?? []);
    queues.set(c.id, q);
    if (q.missing.length) log.push(`[${c.name}] ${q.missing.join("; ")}`);
  }

  let best: { slots: SlotAssignment[]; unassigned: GenerateResult["unassigned"] } | null = null;
  const attempts = opts.attempts ?? 25;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const rnd = rng((opts.seed ?? 1) + attempt * 7919);
    const remaining = new Map<
      string,
      { subject: Subject; teacher: Teacher | null; subject_name: string }[]
    >();
    for (const [cid, q] of queues) remaining.set(cid, shuffle(q.units, rnd));

    const slots: SlotAssignment[] = [];
    const unassigned: GenerateResult["unassigned"] = [];

    for (const day of DAYS) {
      // Track per-class subject usage today
      const dayUse = new Map<string, Map<string, number>>();
      classes.forEach((c) => dayUse.set(c.id, new Map()));

      for (let p = 1; p <= PERIODS_PER_DAY; p++) {
        const busyTeachers = new Set<string>();
        const classOrder = shuffle(classes, rnd);
        for (const cls of classOrder) {
          const pool = remaining.get(cls.id)!;
          const used = dayUse.get(cls.id)!;
          // Find a unit whose teacher isn't busy and subject not over daily cap (2)
          let idx = pool.findIndex(
            (u) =>
              u.teacher && !busyTeachers.has(u.teacher.id) && (used.get(u.subject_name) ?? 0) < 2,
          );
          if (idx === -1) {
            // Relax: ignore daily cap
            idx = pool.findIndex((u) => u.teacher && !busyTeachers.has(u.teacher.id));
          }
          if (idx === -1) {
            unassigned.push({ class_id: cls.id, day, period: p, reason: "no eligible teacher" });
            continue;
          }
          const u = pool.splice(idx, 1)[0];
          busyTeachers.add(u.teacher!.id);
          used.set(u.subject_name, (used.get(u.subject_name) ?? 0) + 1);
          slots.push({
            class_id: cls.id,
            day,
            period_number: p,
            subject_id: u.subject.id,
            teacher_id: u.teacher!.id,
            slot_type: "main",
            is_break: false,
          });
        }
      }
    }

    if (!best || unassigned.length < best.unassigned.length) {
      best = { slots, unassigned };
      if (unassigned.length === 0) break;
    }
  }

  const slots = best!.slots;
  // Compute workload
  const workload: Record<string, { main: number; remedial: number; evening: number }> = {};
  for (const s of slots) {
    if (!s.teacher_id) continue;
    workload[s.teacher_id] ??= { main: 0, remedial: 0, evening: 0 };
    workload[s.teacher_id][s.slot_type]++;
  }

  // Add Remedial slots: weekday evening slot per teacher up to max_remedial
  const remedialDays: Day[] = ["MON", "TUE", "WED", "THU", "FRI"];
  for (const t of teachers) {
    const cap = t.max_remedial;
    if (cap <= 0) continue;
    let used = 0;
    for (const d of remedialDays) {
      if (used >= cap) break;
      slots.push({
        class_id: null,
        day: d,
        period_number: 9,
        subject_id: null,
        teacher_id: t.id,
        slot_type: "remedial",
        is_break: false,
        notes: "Remedial",
      } as SlotAssignment);
      workload[t.id] ??= { main: 0, remedial: 0, evening: 0 };
      workload[t.id].remedial++;
      used++;
    }
  }

  // Evening study supervision (period 10) — round-robin teachers with capacity
  const eveningDays: Day[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const eveTeachers = teachers.filter((t) => t.max_evening > 0);
  const evUsed = new Map<string, number>();
  for (const d of eveningDays) {
    for (const cls of classes) {
      const t = eveTeachers.find((tt) => (evUsed.get(tt.id) ?? 0) < tt.max_evening);
      if (!t) break;
      evUsed.set(t.id, (evUsed.get(t.id) ?? 0) + 1);
      // rotate to balance
      eveTeachers.sort((a, b) => (evUsed.get(a.id) ?? 0) - (evUsed.get(b.id) ?? 0));
      slots.push({
        class_id: cls.id,
        day: d,
        period_number: 10,
        subject_id: null,
        teacher_id: t.id,
        slot_type: "evening",
        is_break: false,
        notes: "Evening Study",
      });
      workload[t.id] ??= { main: 0, remedial: 0, evening: 0 };
      workload[t.id].evening++;
    }
  }

  return { slots, unassigned: best!.unassigned, workload, log };
}
