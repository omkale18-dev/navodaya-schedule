// Shared, dependency-free planning contract. The live master data is authoritative;
// the template is a proposal which an administrator must review before solving.
export type Master = {
  teachers: { id: string; code: string; full_name: string; subject: string; is_active: boolean; designation?: string; category?: string; serial_no?:number|null;
    max_main_periods: number; max_remedial: number; max_evening: number }[];
  classes: { id: string; name: string; group_type: string; display_order: number }[];
  subjects: { id: string; name: string; is_parallel?: boolean }[];
  mappings: { id: string; class_id: string; subject_id: string; teacher_id: string | null;
    parallel_teacher_id?: string | null; periods_per_week: number;
    allocations?: unknown }[];
};
export function isModEligible(t: Master["teachers"][number]): boolean {
  const designation = (t.designation ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const code = t.code.trim().toUpperCase();
  return t.is_active && (t.category ?? "").trim().toUpperCase() !== "ADMIN" &&
    !/\b(?:PRINCIPAL|PRIN|VP|VICE PRINCIPAL|VICE PRIN|V P)\b/.test(designation) &&
    !["PRIN", "PRINCIPAL", "VP", "V.P.", "VICE PRINCIPAL"].includes(code);
}
export type MasterSnapshot = { data: Master; revision: string; published_id: string | null };
export type Kind = "class" | "remedial" | "evening" | "mod" | "holiday_duty";
export type PlanTeacher = { id: string; subjects: string[]; roles: Kind[]; active: boolean;
  mod_rank?: number; gender?: "male" | "female"; max_main_weekly?: number; max_remedial_weekly?: number;
  max_evening_weekly?: number; unavailable_dates?: string[]; duty_history?: Record<string, number>;
  teaching_levels?: string[]; grade_exceptions?: string[] };
export type Group = { id: string; class_id: string; band: string; gender?: "male" | "female" | "mixed"; label?: string; level?: string; facets?: Record<string,string> };
export type Activity = { id: string; kind: Kind; dates: string[]; min_count: number; max_count: number;
  target_count?: number; subject?: string; groups?: string[]; eligible_teachers?: string[];
  mode?: "teach" | "supervise"; gender?: "male" | "female"; windows?: number[][]; block_periods?: number;
  priority?: number; label?: string; preferred_teacher?: string;
  grade_pool?: string[]; grade_preferred?: string[]; core_daily?: boolean; fixed_period?: number;
  min_teaching_days?: number; reference_period?: number;
  parallel_key?: string; room?: string; practical?: boolean };
export type Lock = { activity: string; teacher: string; date: string; start: number };
export type Plan = {
  planning_mode?: "routine" | "operations"; routine_id?: string; operations_month?:string; off_supervision_dates?:string[];
  teachers: PlanTeacher[]; subjects: { id: string; name: string; demanding?: boolean }[];
  groups: Group[];
  calendar: { id: string; teaching?: boolean; holiday_duty?: boolean; holiday_team_size?: number; require_mod?: boolean; require_remedial?: boolean }[];
  activities: Activity[];
  choice_sets?: { id: string; activities: string[]; count: number }[];
  policy?: Record<string, string | number | boolean | string[][] | undefined>;
  periods?: Record<string, number[][]>;
  locked?: Lock[];
  locked_weekly_off?: { teacher: string; duty_date: string; date: string }[];
};
export type Assignment = Lock & { kind: Kind; end: number; period_count: number; groups: string[];
  subject: string | null; mode?: "teach" | "supervise"; replaced_teacher?: string };
// Public historical display fields only: no private leave, locks or eligibility.
export type ReportMetadata = {
  calendar: { id: string; teaching?: boolean; holiday_duty?: boolean }[];
  groups: {id:string; class_id:string; band:string; gender?:Group["gender"]; facets?:Record<string,string>}[];
  classes: {id:string; name:string; display_order:number}[];
  teachers: {id:string; code:string; full_name:string; designation?:string; serial_no?:number|null}[];
  periods: Record<string,number[][]>;
};
export type SolveResult = {
  status: "OPTIMAL" | "FEASIBLE" | string;
  schedule_kind?: "routine" | "operations"; operations_month?:string;
  message?: string;
  diagnostics?: string[];
  assignments: Assignment[];
  weekly_off: { teacher: string; date: string; duty_date: string }[];
  workload?: Record<string, Partial<Record<Kind | "weekly_off", number>>>;
  group_labels?: Record<string, string>;
  teacher_labels?: Record<string, string>;
  subject_labels?: Record<string, string>;
  activity_labels?: Record<string, string>;
  quality?: {version:number; class_requirements:number; lead_assignments:number; core_daily_requirements:number; daily_requirements?:number; max_same_subject_periods:number; max_demanding_run:number; max_daily_demanding?:number; supervised_remedial:number; teaching_remedial:number; grade_exceptions:number; heavy_teacher_days:number; notes:string[]};
  report_metadata?: ReportMetadata;
};
export type PublishedSchedule = {
  id: string; horizon_start: string; horizon_end: string; published_at: string; result: SolveResult;
  routine?: {id:string; horizon_start:string; horizon_end:string; result:SolveResult};
};
export type Draft = { id: string; status: "draft" | "published" | "archived"; horizon_start: string;
  horizon_end: string; created_at: string; snapshot: Plan; result: SolveResult };

const nonDemanding = new Set(["computer", "computer science", "comp", "supw", "art", "music", "pe", "pr",
  "physical education", "health check", "healthcare", "health care", "skill it", "handicraft", "we",
  "work education", "yoga", "library", "counseling", "counselling"]);
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const isDemanding = (s: string) => !nonDemanding.has(normalize(s));
const kinds = new Set<Kind>(["class", "remedial", "evening", "mod", "holiday_duty"]);
const must = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const addDays = (d: string, n: number) => {
  const date = new Date(d + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
const isoDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
export const nextMonday = () => {
  // School calendar is in India, independent of the server or browser zone.
  const local = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const dow = new Date(local).getUTCDay();
  return addDays(local, (8 - dow) % 7);
};

function mappingTeachers(m: Master["mappings"][number]): string[] {
  const ids = new Set<string>();
  if (m.teacher_id) ids.add(m.teacher_id);
  if (m.parallel_teacher_id) ids.add(m.parallel_teacher_id);
  if (Array.isArray(m.allocations)) for (const a of m.allocations) {
    if (a && typeof a === "object") {
      if (typeof a.teacher_id === "string") ids.add(a.teacher_id);
      if (Array.isArray(a.candidate_teacher_ids)) for (const id of a.candidate_teacher_ids) if (typeof id === "string") ids.add(id);
    }
  }
  return [...ids];
}

// For the revised routine, use the actual grade rather than the bell-time band.
export function classLevel(name:string, groupType:string):string {
  const grade=name.toUpperCase().match(/^(XII|XI|VIII|VII|VI|IX|X)(?=[\s-]|$)/)?.[1];
  return grade==="XI"||grade==="XII"?"senior":grade==="IX"||grade==="X"?"middle":
    grade?"junior":groupType.toLowerCase();
}
const gradeKey=(cid:string,sid:string)=>JSON.stringify([cid,sid]);
export function configureGradeEligibility(p:Plan,master:Master) {
  for(const g of p.groups) {
    const c=master.classes.find(x=>x.id===g.class_id);
    if(c)g.level=classLevel(c.name,c.group_type);
  }
  for(const t of p.teachers) {
    const d=master.teachers.find(x=>x.id===t.id)?.designation?.toUpperCase()??"";
    t.teaching_levels=/^PGT\b/.test(d)?["senior"]:/^TGT\b/.test(d)&&!/(COMP|COMPUTER|FCSA)/.test(d)?["junior","middle"]:["junior","middle","senior"];
    // PGT junior exceptions must be explicitly configured, rather than
    // silently carrying an old roster assignment forward.
    t.grade_exceptions=master.mappings.filter(m=>mappingTeachers(m).includes(t.id)&&
      (!/^PGT\b/.test(d)||master.classes.some(c=>c.id===m.class_id&&classLevel(c.name,c.group_type)!=="junior"))).map(m=>gradeKey(m.class_id,m.subject_id));
  }
  refreshGradePools(p);
}
export function refreshGradePools(p:Plan) {
  if(!p.policy?.educational_quality)return;
  for(const a of p.activities) {
    if(!a.subject || (a.kind!=="class"&&a.mode!=="teach")){delete a.grade_pool;delete a.grade_preferred;continue;}
    const groups=p.groups.filter(g=>a.groups?.includes(g.id));
    const normal=(t:PlanTeacher,g:Group)=>!t.teaching_levels||!g.level||t.teaching_levels.includes(g.level);
    // Store only eligible subject teachers, not the entire register repeated
    // across every class/remedial alternative. Real database IDs are UUIDs;
    // inactive historical staff and unrelated subjects otherwise inflate plans.
    const qualified=p.teachers.filter(t=>t.active&&t.subjects.includes(a.subject!)&&
      (a.kind==="class"||t.roles.includes(a.kind))&&(!a.gender||t.gender===a.gender));
    a.grade_preferred=qualified.filter(t=>groups.every(g=>normal(t,g))).map(t=>t.id);
    a.grade_pool=qualified.filter(t=>groups.every(g=>normal(t,g)||(g.level==="middle"&&t.teaching_levels?.length===1&&t.teaching_levels.includes("senior"))||t.grade_exceptions?.includes(gradeKey(g.class_id,a.subject!)))).map(t=>t.id);
  }
}
export const activityTeacherPool=(a:Activity)=>a.eligible_teachers??a.grade_pool;

export function makePlan(master: Master, monday: string): { plan: Plan; warnings: string[] } {
  must(isoDate(monday) && new Date(monday).getUTCDay() === 1, "Select a Monday");
  const days = Array.from({ length: 6 }, (_, i) => addDays(monday, i));
  const holiday = addDays(monday, -1);
  const warnings = [
    "Review proposed subject bounds, group composition and the calendar before generation.",
    "Confirm staff gender, MOD and holiday-duty eligibility; these are not inferred from names.",
    "Duty, remedial and evening activities are editable planning proposals, not copied historical allocations.",
  ];
  const reviewed = (m: Master["mappings"][number]) => Array.isArray(m.allocations) && m.allocations.length > 0 &&
    m.allocations.every(a => a?.source === "reviewed_excel");
  const imported = master.mappings.some(reviewed);
  const splitSubjects = new Map<string, Map<string, string[]>>();
  for (const m of master.mappings.filter(reviewed)) for (const a of m.allocations as {parallel_group?: string}[]) {
    if (!a.parallel_group) continue;
    const classPairs = splitSubjects.get(m.class_id) ?? new Map<string,string[]>();
    const members = classPairs.get(a.parallel_group) ?? [];
    if (!members.includes(m.subject_id)) members.push(m.subject_id);
    classPairs.set(a.parallel_group,members);
    splitSubjects.set(m.class_id,classPairs);
  }
  const groups: Group[] = [];
  for (const c of master.classes) for (const gender of ["male", "female"] as const) {
    groups.push({ id: c.id + ":" + gender, class_id: c.id, gender, band: c.group_type === "Junior" ? "junior" : "senior",
      label: c.name + (gender === "male" ? " boys" : " girls") });
  }
  const splitMembership = new Map<string, Record<string,string>>();
  for (const [cid,pairs] of splitSubjects) for (const [pair,members] of pairs) {
    if (members.length < 2) throw Error("Incomplete parallel group: " + pair);
    const prior = groups.filter(g=>g.class_id===cid);
    if (groups.length - prior.length + prior.length * members.length > 200) throw Error("Too many proposed student groups; review parallel electives.");
    for (const g of prior) {
      groups.splice(groups.indexOf(g),1);
      for (const [index,subject] of members.entries()) {
        const id=g.id+":"+pair+"="+(index+1);
        groups.push({...g,id,label:g.label+" · "+pair+"="+(index+1),facets:{...g.facets,[pair]:master.subjects.find(s=>s.id===subject)?.name??subject}});
        splitMembership.set(id,{...splitMembership.get(g.id),[pair]:subject});
      }
      splitMembership.delete(g.id);
    }
  }
  if (imported) warnings.push("Excel-imported splits and residential roles are proposals. Confirm staff gender and duty eligibility before generation; honorifics only suggest gender.");
  const subjects = master.subjects.map(s => ({ id: s.id, name: s.name, demanding: isDemanding(s.name) }));
  const teachers: PlanTeacher[] = master.teachers.map(t => {
    const ids = new Set(master.mappings.filter(m => mappingTeachers(m).includes(t.id)).map(m => m.subject_id));
    // Exact normalized subject tokens are suggestions only; administrator can review substitutions.
    const tokens = t.subject.split(/[+,/;]/).map(normalize);
    for (const s of subjects) if (tokens.includes(normalize(s.name))) ids.add(s.id);
    const designation = (t.designation ?? "").toUpperCase();
    const honorific = t.full_name.toUpperCase();
    const gender = imported ? /FEMALE/.test(designation) || /^(MRS|MS)\b/.test(honorific) ? "female" :
      /MALE/.test(designation) || /^MR\b/.test(honorific) ? "male" : undefined : undefined;
    return { id: t.id, active: t.is_active, subjects: [...ids], gender, roles: [
        ...(imported && t.is_active ? [...(isModEligible(t) ? ["mod" as const] : []), ...(gender ? ["holiday_duty" as const] : [])] : []),
        ...(t.max_remedial > 0 ? ["remedial" as const] : []),
        ...(t.max_evening > 0 && (!imported || gender) ? ["evening" as const] : []),
      ], max_main_weekly: t.max_main_periods, max_remedial_weekly: t.max_remedial,
      max_evening_weekly: t.max_evening, unavailable_dates: [], duty_history: {} };
  });
  const activities: Activity[] = [];
  const choices: NonNullable<Plan["choice_sets"]> = [];
  const classGroups = (cid: string) => groups.filter(g => g.class_id === cid).map(g => g.id);
  for (const m of master.mappings) {
    const s = master.subjects.find(x => x.id === m.subject_id);
    const c = master.classes.find(x => x.id === m.class_id);
    if (!s || !c || m.periods_per_week < 1) continue;
    if (reviewed(m)) {
      const counts = new Map<string,number>();
      for (const a of m.allocations as {parallel_group?:string;periods_per_week:number}[]) {
        const pair=a.parallel_group ?? "";
        counts.set(pair,(counts.get(pair) ?? 0)+a.periods_per_week);
      }
      for (const [pair,target] of counts) {
        const members=classGroups(c.id).filter(id=>!pair || splitMembership.get(id)?.[pair]===s.id);
        if (!members.length || !Number.isInteger(target) || target<1) throw Error("Invalid reviewed class allocation: "+c.name+" / "+s.name);
        activities.push({id:"class:"+m.id+(pair?":"+pair:""),kind:"class",dates:days,groups:members,subject:s.id,
          min_count:pair?target:Math.max(1,target-1),max_count:pair?target:target+1,target_count:target});
      }
      continue;
    }
    if (s.is_parallel || m.parallel_teacher_id || (Array.isArray(m.allocations) && m.allocations.some(a => a?.parallel_group))) {
      warnings.push(`${c.name} / ${s.name}: explicitly review split-elective groups and activity periods in Curriculum.`);
      // Keep the subject in the template, but mark the unresolved grouping.
    }
    const target = m.periods_per_week;
    activities.push({ id: "class:" + m.id, kind: "class", dates: days, groups: classGroups(c.id), subject: s.id,
      min_count: Math.max(1, target - 1), max_count: target + 1, target_count: target });
  }
  // One required session per class/window; the solver can select a demanding subject
  // or supervised study. Saturday remedial is excluded in the reference format.
  for (const c of master.classes) for (const d of days.slice(0, 5)) {
    const windows = c.group_type === "Junior" && d !== days[2] ? [[915, 960], [960, 1005]] : [[915, 1005]];
    for (const window of windows) {
      const prefix = `remedial:${c.id}:${d}:${window[0]}`;
      const alternatives: string[] = [];
      for (const m of master.mappings.filter(m => m.class_id === c.id && subjects.find(s => s.id === m.subject_id)?.demanding)) {
        if (!classGroups(c.id).every(g=>activities.some(a=>a.kind==="class"&&a.subject===m.subject_id&&a.groups?.includes(g)))) continue;
        const id = prefix + ":" + m.subject_id;
        if (alternatives.includes(id)) continue;
        alternatives.push(id);
        activities.push({ id, kind: "remedial", dates: [d], groups: classGroups(c.id), subject: m.subject_id,
          mode: "teach", windows: [window], min_count: 0, max_count: 1, target_count: 0, priority: 1 });
      }
      const id = prefix + ":study";
      alternatives.push(id);
      activities.push({ id, kind: "remedial", dates: [d], groups: classGroups(c.id), mode: "supervise",
        windows: [window], min_count: 0, max_count: 1, target_count: 0, priority: 2 });
      choices.push({ id: prefix, activities: alternatives, count: 1 });
    }
  }
  // Proposed gender-separated supervision groups, adjustable for the selected school.
  const gradeBand = (name: string) => {
    const grade = name.toUpperCase().match(/^(XII|XI|VIII|VII|VI|IX|X)(?=[\s-]|$)/)?.[1];
    return grade === "VI" ? "VI" : grade === "VII" || grade === "VIII" ? "VII-VIII" :
      grade === "IX" || grade === "X" ? "IX-X" : grade === "XI" || grade === "XII" ? "XI-XII" : name;
  };
  const eveningGroups = new Map<string, Group[]>();
  for (const g of groups) {
    const c = master.classes.find(c => c.id === g.class_id)!;
    const key = gradeBand(c.name) + "-" + g.gender;
    const list = eveningGroups.get(key) ?? [];
    list.push(g);
    eveningGroups.set(key, list);
  }
  for (const d of days) {
    for (const [key, members] of eveningGroups) {
      const end = key.startsWith("VI-") || key.startsWith("VII-VIII") ? 1185 : 1200;
      activities.push({ id: `evening:${key}:${d}`, kind: "evening", dates: [d],
        groups: members.map(g => g.id), gender: members[0].gender as "male" | "female", windows: [[1110, end]], min_count: 1, max_count: 1 });
    }
    activities.push({ id: "mod:" + d, kind: "mod", dates: [d], min_count: 1, max_count: 1 });
  }
  for (const house of ["Aravali", "Nilgiri", "Shivalik", "Udaygiri", "Girls-1", "Girls-2"]) {
    activities.push({ id: "holiday:" + house, kind: "holiday_duty", dates: [holiday],
      label: house, gender: house.startsWith("Girls") ? "female" : "male", windows: [[630, 750]], min_count: 1, max_count: 1 });
  }
  if (!master.mappings.length) warnings.push("No approved class-subject mappings exist. Import or configure them first.");
  const plan: Plan = { teachers, subjects, groups,
    calendar: [{ id: holiday, holiday_duty: true, holiday_team_size: 6 },
      ...days.map((id, i) => ({ id, teaching: true, require_mod: true, require_remedial: i < 5 }))],
    activities, choice_sets: choices, policy: { max_main_daily: 6, max_consecutive: 3, max_demanding: 3,
      max_weekly_off_daily: 2, demanding_mode: "distinct", fill_all_academic: true } };
  return { plan, warnings };
}

function uniqueIds(rows: { id: string }[], label: string, max: number) {
  must(Array.isArray(rows) && rows.length > 0 && rows.length <= max, `Invalid ${label} list`);
  const ids = new Set<string>();
  for (const row of rows) {
    must(row && typeof row.id === "string" && row.id.length > 0 && row.id.length <= 200 && !ids.has(row.id), `Duplicate or invalid ${label} ID`);
    ids.add(row.id);
  }
  return ids;
}

// The server verifies that the reviewed plan still refers to current school
// data. It never derives authorization from the client or an imported name.
export function validatePlan(raw: unknown, master: Master): Plan {
  must(raw && typeof raw === "object", "Planning JSON must be an object");
  const p = structuredClone(raw) as Plan;
  // Monthly metadata is assembled only by the trusted server after weekly solves.
  delete p.operations_month;delete p.off_supervision_dates;
  must(p.planning_mode === undefined || ["routine","operations"].includes(p.planning_mode), "Invalid planning mode");
  const routine = p.planning_mode === "routine";
  if(routine) {
    must(p.policy?.educational_quality===true,"Prepare a fresh regular timetable using the revised educational rules.");
    must(p.policy?.demanding_mode==="consecutive","Use the approved three-consecutive-demanding-period rule.");
  }
  const teacherIds = uniqueIds(p.teachers, "teacher", 150);
  const subjectIds = uniqueIds(p.subjects, "subject", 150);
  const groupIds = uniqueIds(p.groups, "group", 200);
  const dates = uniqueIds(p.calendar, "date", 32);
  uniqueIds(p.activities, "activity", 2000);
  const liveTeachers = new Map(master.teachers.map(t => [t.id, t]));
  const liveSubjects = new Map(master.subjects.map(s => [s.id, s]));
  const liveClasses = new Map(master.classes.map(c => [c.id, c]));
  must(master.classes.length && master.mappings.length, "Configure classes and subject mappings before generating.");
  for (const t of p.teachers) {
    const live = liveTeachers.get(t.id);
    must(live, "Unknown or removed teacher: " + t.id);
    t.active = live!.is_active && t.active !== false;
    // Derive MOD precedence from authoritative school records, not client input.
    const category = (live!.category ?? "").trim().toUpperCase();
    const designation = (live!.designation ?? "").trim().toUpperCase();
    t.mod_rank = category === "PGT" || (!category && /^PGT\b/.test(designation)) ? 0 :
      category === "TGT" || (!category && /^TGT\b/.test(designation)) ? 1 : 2;
    must(Array.isArray(t.subjects) && t.subjects.every(s => subjectIds.has(s)), "Invalid teacher subject list");
    must(Array.isArray(t.roles) && t.roles.every(k => kinds.has(k)), "Invalid teacher role list");
    // Enforce the current school roster even when a saved routine has outdated roles.
    t.roles = t.roles.filter(k => k !== "mod");
    if (t.active && isModEligible(live!)) t.roles.push("mod");
    must(t.unavailable_dates === undefined || (Array.isArray(t.unavailable_dates) && t.unavailable_dates.every(d=>dates.has(d))), "Invalid unavailable dates");
    if (routine) t.unavailable_dates = [];
    must(t.gender === undefined || ["male", "female"].includes(t.gender), "Invalid teacher gender");
  }
  for (const s of p.subjects) {
    must(liveSubjects.has(s.id), "Unknown subject: " + s.id);
    s.name = liveSubjects.get(s.id)!.name;
    // Confirmed school rule takes precedence over accidental edits to the classification.
    s.demanding = isDemanding(s.name);
  }
  for (const g of p.groups) {
    const c = liveClasses.get(g.class_id);
    must(c, "Unknown class group: " + g.class_id);
    g.label = typeof g.label === "string" && g.label.trim() ? g.label.slice(0, 120) : c!.name;
  }
  for (const c of master.classes) must(p.groups.some(g => g.class_id === c.id), "Missing student groups: " + c.name);
  for (const d of p.calendar) must(isoDate(d.id), "Invalid calendar date");
  const sorted = [...dates].sort();
  must((Date.parse(sorted.at(-1)!) - Date.parse(sorted[0])) / 86400000 <= 31, "Planning horizon exceeds 32 days");
  must(p.calendar.some(d => d.teaching), "Include teaching days");
  if (routine) {
    must(p.calendar.length===6 && sorted.every((d,i)=>d===addDays(sorted[0],i)) && new Date(sorted[0]).getUTCDay()===1 &&
      p.calendar.every(d=>d.teaching&&!d.require_mod&&!d.holiday_duty) &&
      p.activities.every(a=>!["mod","holiday_duty"].includes(a.kind)) && !p.locked_weekly_off?.length,
      "Routine must contain six teaching days only; plan duties separately.");
  }
  must(p.choice_sets === undefined || (Array.isArray(p.choice_sets) && p.choice_sets.every(c=>c&&typeof c.id==="string"&&Array.isArray(c.activities)&&c.activities.every(id=>typeof id==="string")&&Number.isInteger(c.count)&&c.count>=1)), "Invalid session choices");
  must(p.locked === undefined || (Array.isArray(p.locked)&&p.locked.every(l=>l&&typeof l.activity==="string"&&teacherIds.has(l.teacher)&&dates.has(l.date)&&Number.isInteger(l.start))), "Invalid assignment locks");
  must(p.locked_weekly_off === undefined || (Array.isArray(p.locked_weekly_off)&&p.locked_weekly_off.every(l=>l&&teacherIds.has(l.teacher)&&dates.has(l.date)&&dates.has(l.duty_date))), "Invalid weekly-off locks");
  const validWindow=(w:unknown):w is number[]=>Array.isArray(w)&&w.length===2&&w.every(Number.isInteger)&&w[0]>=0&&w[1]<=1440&&w[0]<w[1];
  must(p.periods===undefined||(p.periods&&typeof p.periods==="object"&&Object.values(p.periods).every(w=>Array.isArray(w)&&w.length>0&&w.every(validWindow))), "Invalid bell timings");
  const groupById = new Map(p.groups.map(g => [g.id, g]));
  for (const a of p.activities) {
    must(kinds.has(a.kind) && Array.isArray(a.dates) && a.dates.length && a.dates.every(d => dates.has(d)), "Invalid activity: " + a.id);
    must(!a.subject || subjectIds.has(a.subject), "Unknown activity subject: " + a.id);
    must(!a.groups || (Array.isArray(a.groups) && a.groups.every(g => groupIds.has(g))), "Unknown activity group: " + a.id);
    must(!a.preferred_teacher || (p.planning_mode==="operations" && teacherIds.has(a.preferred_teacher)), "Invalid preferred teacher");
    must(!a.eligible_teachers || (Array.isArray(a.eligible_teachers) && a.eligible_teachers.every(t => teacherIds.has(t))), "Unknown eligible teacher: " + a.id);
    if(routine&&a.kind==="class"){
      must(a.min_count===a.max_count&&a.target_count===a.min_count&&a.min_count>=1,"Set exact approved weekly periods for "+a.id);
      must(!!a.subject || a.mode==="supervise","Academic requirement needs a subject or supervised study.");
      must(a.fixed_period===undefined||(a.core_daily&&Number.isInteger(a.fixed_period)&&a.fixed_period>=1&&a.fixed_period<=8),"Invalid fixed period");
      must(a.reference_period===undefined||(Number.isInteger(a.reference_period)&&a.reference_period>=1&&a.reference_period<=8),"Invalid historical reference period");
      must(a.min_teaching_days===undefined||(Number.isInteger(a.min_teaching_days)&&a.min_teaching_days>=1&&a.min_teaching_days<=a.dates.length&&a.min_teaching_days*(a.block_periods??1)<=a.min_count),"Minimum teaching days exceed available days or weekly periods: "+a.id);
      must(a.room===undefined||(typeof a.room==="string"&&a.room.trim().length>0&&a.room.length<=120),"Invalid shared room");
      must(a.parallel_key===undefined||(typeof a.parallel_key==="string"&&a.parallel_key.length<=200),"Invalid practical rotation");
      if(a.room)a.room=a.room.trim().toLowerCase();
      if(a.core_daily)must(a.min_count>=a.dates.length&&(a.block_periods??1)===1,"Daily core lesson needs one period on every teaching day.");
    }
    if (a.kind === "evening" || a.kind === "holiday_duty") {
      must(a.gender === "male" || a.gender === "female", "Specify gender eligibility: " + a.id);
      if (a.kind === "evening") must(a.groups?.every(g => groupById.get(g)?.gender === a.gender), "Evening group gender mismatch: " + a.id);
    }
    must(a.windows===undefined||(Array.isArray(a.windows)&&a.windows.every(validWindow)), "Invalid activity time window");
    if (a.label !== undefined) { must(typeof a.label === "string", "Invalid activity label"); a.label = a.label.trim().slice(0, 120); }
    const validCounts = Number.isInteger(a.min_count) && Number.isInteger(a.max_count) && a.min_count >= 0 && a.max_count >= a.min_count;
    must(validCounts, "Invalid subject/activity bounds: " + a.id);
  }
  for (const m of master.mappings) {
    if (m.periods_per_week < 1) continue;
    const matching = p.activities.filter(a => a.kind === "class" && a.subject === m.subject_id && a.min_count > 0 &&
      a.groups?.some(g => groupById.get(g)?.class_id === m.class_id));
    must(matching.length, 
      "Missing required class/subject: " + (liveClasses.get(m.class_id)?.name ?? m.class_id) + " / " + (liveSubjects.get(m.subject_id)?.name ?? m.subject_id));
    const requiresSplit = Boolean(liveSubjects.get(m.subject_id)?.is_parallel || m.parallel_teacher_id ||
      (Array.isArray(m.allocations) && m.allocations.some(a => a?.parallel_group)));
    if(routine){
      const hasWhole = !Array.isArray(m.allocations)||!m.allocations.length||m.allocations.some(a=>!a?.parallel_group);
      if(hasWhole&&!requiresSplit) must(p.groups.filter(g=>g.class_id===m.class_id).every(g=>matching.some(a=>a.groups?.includes(g.id))),
        "Every student in "+liveClasses.get(m.class_id)?.name+" must receive "+liveSubjects.get(m.subject_id)?.name);
    }
    if (requiresSplit) {
      const classGroupCount = p.groups.filter(g => g.class_id === m.class_id).length;
      must(matching.some(a => (a.groups?.filter(g => groupById.get(g)?.class_id === m.class_id).length ?? 0) < classGroupCount),
        "Configure split student groups for " + liveClasses.get(m.class_id)?.name + " / " + liveSubjects.get(m.subject_id)?.name);
    }
  }
  for (const d of p.calendar.filter(d => d.teaching)) {
    if (!routine) must(d.require_mod === true && p.activities.some(a => a.kind === "mod" && a.dates.includes(d.id)), "MOD coverage required: " + d.id);
    for (const g of p.groups) {
      must(p.activities.some(a => a.kind === "evening" && a.dates.length === 1 && a.dates[0] === d.id && a.groups?.includes(g.id) && a.min_count > 0),
        "Missing evening study for " + g.label + " on " + d.id);
      if (d.require_remedial !== false && new Date(d.id).getUTCDay() !== 6) {
        const mandatory = p.activities.some(a => a.kind === "remedial" && a.dates.length === 1 &&
          a.dates[0] === d.id && a.groups?.includes(g.id) && a.min_count > 0);
        const choice = p.choice_sets?.some(c => c.count >= 1 && c.activities.length > 0 && c.activities.every(id => {
          const a = p.activities.find(a => a.id === id);
          return a?.kind === "remedial" && a.dates.length === 1 && a.dates[0] === d.id && a.groups?.includes(g.id);
        }));
        must(mandatory || choice, "Missing required remedial session for " + g.label + " on " + d.id);
      }
    }
  }
  for (const d of p.calendar.filter(d => d.holiday_duty)) {
    must(d.holiday_team_size === undefined || d.holiday_team_size === 6, "Holiday team must have six members");
    const roles = p.activities.filter(a => a.kind === "holiday_duty" && a.dates.length === 1 && a.dates[0] === d.id &&
      a.min_count === 1 && a.max_count === 1);
    must(roles.length === 6, "Specify six separate holiday-duty roles on " + d.id);
  }
  must(p.activities.some(a => a.kind === "remedial"), "Remedial activities required");
  must(p.activities.some(a => a.kind === "holiday_duty") || !p.calendar.some(d => d.holiday_duty), "Holiday duties required on marked dates");
  // Do not let an edited JSON disable the agreed hard limits.
  p.policy = { ...p.policy, max_main_daily: 6, max_consecutive: 3, max_demanding: 3,
    max_weekly_off_daily: 2, fill_all_academic: true, demanding_mode: p.policy?.educational_quality?"consecutive":"distinct", demanding_scope: "class" };
  if(p.policy.educational_quality)configureGradeEligibility(p,master);
  const physics = p.subjects.filter(s => normalize(s.name) === "physics");
  const chemistry = p.subjects.filter(s => normalize(s.name) === "chemistry");
  const pairs = Array.isArray(p.policy.critical_subject_pairs) ? p.policy.critical_subject_pairs : [];
  p.policy.critical_subject_pairs = [...new Map([...pairs, ...physics.flatMap(a => chemistry.map(b => [a.id, b.id]))].map(pair=>[pair.join(":"),pair])).values()];
  return p;
}

export const kindLabels: Record<Kind, string> = { class: "Class timetable", remedial: "Remedial", evening: "Evening study", mod: "MOD", holiday_duty: "Holiday duty" };
export function clock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

