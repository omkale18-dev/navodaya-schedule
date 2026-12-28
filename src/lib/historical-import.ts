// Pure parser for the school's CLASS TT + staff short-code workbook format.
// The source timetable supplies weekly subject demand and observed daily patterns, not locked placements.
const norm = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");
const compact = (v: unknown) => norm(v).toUpperCase().replace(/\s/g, "");
const aliases: Record<string, string> = {
  "SO.SCI.": "Social Science", SOSCI: "Social Science", ENG: "English", MATHS: "Mathematics", HIN: "Hindi",
  SCI: "Science", MAR: "Marathi", MUSIC: "Music", GERMAN: "German", SUPW: "SUPW", ART: "Art", LIB: "Library",
  COMP: "Computer", "P.E.": "PE", PE: "PE", "PE(ALL)": "PE", "P.E.(ALL)": "PE",
  "SKILL(HANDICRAFT)": "Handicraft", "SKILL(IT)": "Skill/IT", SKILL: "Skill/IT", ECO: "Economics",
  PHY: "Physics", CHEM: "Chemistry", BIO: "Biology", "MAR(LOCAL)": "Marathi (Local)", "MAR(MIG)": "Marathi (Migration)",
  "HINDI(LOCAL)": "Hindi (Local)", "HIN(MIG)": "Hindi (Migration)", "B.S.": "Business Studies", "ACC.": "Accountancy", WE: "WE", YOGA: "Yoga",
};
const pairs: Record<string, string[]> = { "MATHS/HIN": ["Mathematics", "Hindi"], "BIO/PE": ["Biology", "PE"], "PHY/CHEM": ["Physics", "Chemistry"] };
const days = ["MON","TUE","WED","THUS","THU","FRI","SAT"];
const family = (s: string) => s.replace(/ \((Local|Migration)\)$/, "");
export type RosterTeacher = {code: string; full_name: string; designation: string; subjects: string[]};
export type DailyPattern = {days: number; reference_period?: number};
export type ReviewedAllocation = {class_name: string; subject_name: string; source_code: string; teacher_code: string | null;
  candidate_teacher_codes: string[]; parallel_group: string; periods_per_week: number; daily_pattern?: DailyPattern};
export type HistoricalDraft = {teachers: RosterTeacher[]; classes: {name: string}[]; subjects: string[];
  mappings: ReviewedAllocation[]; occupied: number; paired: number; blank: number; warnings: string[]};
export function parseHistoricalRows(data: {roster: unknown[][]; timetable: unknown[][]}): HistoricalDraft {
  const teachers: RosterTeacher[] = data.roster.filter(r => /^\d+$/.test(norm(r[0])) && norm(r[1]) && norm(r[2]) && norm(r[3]))
    .map(r => ({code: compact(r[3]), full_name: norm(r[1]), designation: norm(r[2]), subjects: []}));
  const roster = new Map(teachers.map(t => [t.code,t]));
  if (!teachers.length || roster.size !== teachers.length) throw Error("Staff short-code sheet is empty or contains duplicate codes.");
  const codes = [...new Set([...roster.keys(),"HP","PK","FCSA","TGT-HIN"])].sort((a,b)=>b.length-a.length);
  const mappings = new Map<string, ReviewedAllocation>();
  const appearances = new Map<string, Map<string, Set<number>>>();
  const academicCols = [1,2,3,4,5,7,8,9];
  const classes = new Map<string, Set<string>>();
  let cls = "", occupied = 0, paired = 0, blank = 0;
  for (const row of data.timetable) {
    const first = compact(row[0]);
    if (first.startsWith("CLASS-")) {
      const match = first.slice(6).replace(/-/g,"").match(/^(XII|XI|VIII|VII|VI|IX|X)(A|B|SCI|COM)$/);
      if (!match) throw Error("Unrecognized class: " + first);
      cls = match[1]+"-"+match[2];
      if (!classes.has(cls)) classes.set(cls,new Set());
    }
    if (!days.includes(first)) continue;
    if (!cls) throw Error("Timetable day without a class.");
    const day = first === "THUS" ? "THU" : first;
    if (classes.get(cls)!.has(day)) throw Error("Duplicate timetable day: "+cls+" "+day);
    classes.get(cls)!.add(day);
    for (const [periodIndex, col] of academicCols.entries()) {
      const raw = norm(row[col]), cell = compact(raw);
      if (!cell) { blank++; continue; } occupied++;
      const add = (subject: string | undefined, sourceCode: string, pair = "") => {
        if (!subject) throw Error("Unknown subject in "+cls+": "+raw);
        const key = JSON.stringify([cls,subject,sourceCode,pair]);
        const known = roster.get(sourceCode);
        const mapping = mappings.get(key) ?? {class_name:cls,subject_name:subject,source_code:sourceCode,teacher_code:known?sourceCode:null,candidate_teacher_codes:[],parallel_group:pair,periods_per_week:0};
        mapping.periods_per_week++;
        mappings.set(key,mapping);
        // Merge across teacher codes, but keep elective/theory allocations distinct.
        const patternKey = JSON.stringify([cls,subject,pair]);
        const byDay = appearances.get(patternKey) ?? new Map<string, Set<number>>();
        const slots = byDay.get(day) ?? new Set<number>();
        slots.add(periodIndex + 1);
        byDay.set(day,slots); appearances.set(patternKey,byDay);
        if (known && !known.subjects.includes(family(subject))) known.subjects.push(family(subject));
      };
      const match = cell.match(/^(MATHS\/HIN|BIO\/PE|PHY\/CHEM)\(([A-Z0-9-]+)\/([A-Z0-9-]+)\)$/);
      if (match) { paired++; pairs[match[1]].forEach((s,i)=>add(s,match[i+2],match[1])); continue; }
      if (/^V\.?P\.?\/(COUNSELOR|COUNSELING)\(PK\)$/.test(cell)) { add("Counseling","PK"); continue; }
      const suffix = cell.match(/\(([A-Z0-9-]+)\)$/)?.[1];
      const code = codes.find(c => cell.endsWith("("+c+")") || cell.endsWith(c)) ?? suffix;
      if (!code) throw Error("Unknown teacher reference in "+cls+": "+raw);
      const prefix = (cell.endsWith("("+code+")") ? cell.slice(0,-code.length-2) : cell.slice(0,-code.length)).replace(/-$/,"");
      const designation = compact(roster.get(code)?.designation);
      // HC is overloaded in these workbooks: use the staff designation, never the code alone.
      const subject = prefix === "HC" ? (/NURSE|HEALTH/.test(designation) ? "Health Check" : /SUPW|HANDICRAFT/.test(designation) ? "Handicraft" : undefined) : aliases[prefix];
      add(subject,code);
    }
  }
  if (!classes.size || !occupied || [...classes.values()].some(d=>d.size!==6)) throw Error("A complete Monday–Saturday timetable is required for every imported class.");
  for (const t of teachers) {
    const d = compact(t.designation);
    for (const [test, subject] of [[/HIN/,"Hindi"],[/MAR/,"Marathi"],[/COUNSEL/,"Counseling"],[/COMP|FCSA/,"Computer"],[/COMP|FCSA/,"Skill/IT"]] as const)
      if (test.test(d) && !t.subjects.includes(subject)) t.subjects.push(subject);
  }
  const rows = [...mappings.values()];
  for (const m of rows) {
    const byDay = appearances.get(JSON.stringify([m.class_name,m.subject_name,m.parallel_group]))!;
    // Only infer a daily rule if it really appeared on every teaching day.
    // Do not assume a six-period subject was taught daily.
    if (byDay.size !== classes.get(m.class_name)!.size) continue;
    const common = academicCols.map((_,i)=>i+1).filter(p=>[...byDay.values()].every(slots=>slots.has(p)));
    m.daily_pattern = {days:byDay.size,...(common.length ? {reference_period:common[0]} : {})};
  }
  for (const m of rows) if (!m.teacher_code)
    m.candidate_teacher_codes = teachers.filter(t=>t.subjects.includes(family(m.subject_name))).map(t=>t.code);
  const warnings = [
    "Weekly subject demand and daily subject patterns are taken from the uploaded timetable. Review daily frequency and same-slot rules in Generate; old period numbers are preferences, not locks.",
    "HC is interpreted using staff designation (Health Check or Handicraft).",
    "Parallel subjects create provisional student groups. Review their composition before generation.",
    "Unlisted teacher codes use a reviewed subject-qualified pool; no missing identity is invented.",
    "Proposed planning caps: 36 academic, 5 remedial, 4 evening per week. Review actual eligibility and limits in Generate.",
  ];
  if (blank) warnings.push(blank+" empty academic cells were left unassigned; the engine may fill them within reviewed subject bounds.");
  return {teachers,classes:[...classes.keys()].map(name=>({name})),subjects:[...new Set(rows.map(m=>m.subject_name))].sort(),mappings:rows,occupied,paired,blank,warnings};
}
export function historicalErrors(d: HistoricalDraft): string[] {
  const errors: string[] = [];
  const codes = new Set(d.teachers.map(t=>t.code));
  if (codes.size!==d.teachers.length || d.teachers.some(t=>!t.code || !t.full_name.trim())) errors.push("Every teacher needs a unique code and name.");
  for (const m of d.mappings) {
    if (m.teacher_code ? !codes.has(m.teacher_code) : !m.candidate_teacher_codes.length || m.candidate_teacher_codes.some(c=>!codes.has(c)))
      errors.push("No eligible teacher for "+m.source_code+" / "+m.subject_name);
  }
  return [...new Set(errors)];
}
