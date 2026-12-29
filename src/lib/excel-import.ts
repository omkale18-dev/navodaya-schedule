import { supabase } from "@/integrations/supabase/client";
import type { Database, TablesInsert } from "@/integrations/supabase/types";

type TeacherCategory = Database["public"]["Enums"]["teacher_category"];
type ClassGroup = Database["public"]["Enums"]["class_group"];
type SubjectType = Database["public"]["Enums"]["subject_type"];

export type ImportTeacher = TablesInsert<"teachers">;
export type ImportClass = TablesInsert<"classes"> & {
  class_teacher_code?: string | null;
  class_teacher_name?: string | null;
};
export type ImportSubject = TablesInsert<"subjects">;
export type ImportMapping = {
  class_name: string;
  subject_name: string;
  teacher_code: string | null;
  periods_per_week: number;
  parallel_group?: string;
};

export type WorkloadReview = {
  name: string;
  source: string;
  row: number;
  main: number;
  remedial: number;
  evening: number;
  warning: string;
};

export type SchoolImportDraft = {
  workload_reviews?: WorkloadReview[];
  teachers: ImportTeacher[];
  classes: ImportClass[];
  subjects: ImportSubject[];
  mappings: ImportMapping[];
  warnings: string[];
};

export type ImportResult = {
  teachers: number;
  classes: number;
  subjects: number;
  mappings: number;
  warnings: string[];
};

type WorksheetLike = {
  name: string;
  rowCount: number;
  columnCount: number;
  getCell: (row: number, col: number) => { value: unknown };
};

const subjectAliases: Array<[RegExp, string, SubjectType]> = [
  [/\b(HC)\b/i, "Handicraft", "Special"],
  [/\b(SKILL|HANDICRAFT|DATA\s*SCIENCE)\b/i, "Skill/IT", "Special"],
  [/\b(SO\.?\s*SCI\.?|S\.?\s*SC\.?|SOCIAL\s*SCIENCE)\b/i, "Social Science", "Core"],
  [/\b(ENG\.?|ENGLISH)\b/i, "English", "Core"],
  [/\b(HIN\.?|HINDI)\b/i, "Hindi", "Core"],
  [/\b(MAR\.?|MARATHI)\b/i, "Marathi", "Core"],
  [/\b(MATHS?|MATHEMATICS)\b/i, "Mathematics", "Core"],
  [/\b(SCI\.?|SCIENCE)\b/i, "Science", "Core"],
  [/\b(BIO\.?|BIOLOGY)\b/i, "Biology", "Core"],
  [/\b(PHY\.?|PHYSICS)\b/i, "Physics", "Core"],
  [/\b(CHEM\.?|CHEMISTRY)\b/i, "Chemistry", "Core"],
  [/\b(ECO\.?|ECONOMICS)\b/i, "Economics", "Core"],
  [/\b(ACC\.?|ACCOUNTANCY)\b/i, "Accountancy", "Core"],
  [/\b(B\.?\s*S(?:T)?\.?|BUSINESS\s*STUDIES)\b/i, "Business Studies", "Core"],
  [/\b(COMP\.?|COMPUTER|ATL|ICT|IT)\b/i, "Computer", "Special"],
  [/\b(GERMAN|G\.?L\.?)\b/i, "German", "Special"],
  [/\b(ART|DRAWING|ACP)\b/i, "Art", "Special"],
  [/\b(MUSIC)\b/i, "Music", "Special"],
  [/\b(P\.?\s*E\.?|PET|SPORTS)\b/i, "PE", "Special"],
  [/\b(LIB\.?|LIBRARY)\b/i, "Library", "Special"],
  [/\b(SUPW)\b/i, "SUPW", "Special"],
  [/\b(SKILL|HANDICRAFT|DATA\s*SCIENCE)\b/i, "Skill/IT", "Special"],
  [/\b(COUNSELL?ING|COUNSELL?OR)\b/i, "Counseling", "Special"],
  [/\b(YOGA)\b/i, "Yoga", "Special"],
  [/\b(AGRI|AGRICULTURE)\b/i, "Agriculture", "Special"],
  [/\b(WE|WORK\s*EDUCATION)\b/i, "WE", "Special"],
];

const romanOrder = new Map([
  ["VI", 1],
  ["VII", 3],
  ["VIII", 5],
  ["IX", 7],
  ["X", 9],
  ["XI", 11],
  ["XII", 13],
]);

const nonTeacherCodes = new Set([
  "ENG",
  "HIN",
  "MAR",
  "SCI",
  "MATH",
  "MATHS",
  "COMP",
  "COM",
  "ART",
  "PE",
  "PET",
  "LIB",
  "SUPW",
  "GL",
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
]);

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    const maybeText = value as {
      text?: string;
      result?: unknown;
      richText?: Array<{ text: string }>;
    };
    if (maybeText.text) return maybeText.text.trim();
    if (maybeText.result !== undefined) return cellText(maybeText.result);
    if (maybeText.richText)
      return maybeText.richText
        .map((part) => part.text)
        .join("")
        .trim();
  }
  return "";
}

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeName(value: string): string {
  return normalizeSpaces(value)
    .replace(/\b(MR|MRS|MS|DR)\.?\s+/gi, "")
    .replace(/[^A-Z0-9]/gi, "")
    .toUpperCase();
}

function normalizeClassName(value: string): string | null {
  const raw = normalizeSpaces(value)
    .replace(/^CLASS[-\s:]*/i, "")
    .replace(/\./g, "")
    .replace(/[-\s]+/g, "")
    .toUpperCase();
  const match = raw.match(/^(VI{0,2}|VIII|IX|X|XI|XII)(A|B|SCI|COM|SCIENCE|COMMERCE)?$/);
  if (!match) return null;
  const grade = match[1];
  const section = match[2] ?? "";
  if (section === "SCIENCE") return `${grade}-SCI`;
  if (section === "COMMERCE") return `${grade}-COM`;
  return section ? `${grade}-${section}` : grade;
}

function classGroup(name: string): ClassGroup {
  if (name.startsWith("XI") || name.startsWith("XII")) return "Senior";
  if (name.startsWith("IX") || name.startsWith("X")) return "Middle";
  return "Junior";
}

function classStream(name: string): string {
  if (name.includes("SCI")) return "Science";
  if (name.includes("COM")) return "Commerce";
  return "General";
}

function classOrder(name: string): number {
  const grade = name.split("-")[0];
  const base = grade ? romanOrder.get(grade)! : 99;
  if (name.endsWith("-B") || name.endsWith("-COM")) return base + 1;
  return base;
}

function categoryFromDesignation(designation: string): TeacherCategory {
  const text = designation.toUpperCase();
  if (text.includes("PRINCIPAL") || text.includes("VICE")) return "Admin";
  if (text.includes("PGT")) return "PGT";
  if (text.includes("TGT")) return "TGT";
  return "Special";
}

function subjectFromText(text: string): string {
  const match = subjectAliases.find(([regex]) => regex.test(text));
  return (
    match?.[1] ?? (normalizeSpaces(text.replace(/^(PGT|TGT|PRT|PET)[-\s]*/i, "")) || "General")
  );
}

function subjectTypeFromName(name: string): SubjectType {
  return subjectAliases.find(([, subject]) => subject === name)?.[2] ?? "Core";
}

function makeSubject(name: string): ImportSubject {
  const subject_type = subjectTypeFromName(name);
  return {
    name,
    subject_type,
    is_parallel: subject_type === "Parallel",
    applicable_groups: ["Junior", "Middle", "Senior"],
  };
}

function mergeByKey<T>(items: T[], key: (item: T) => string): T[] {
  return Array.from(new Map(items.map((item) => [key(item), item])).values());
}

function findHeaderRow(ws: WorksheetLike, labels: string[]): number | null {
  for (let row = 1; row <= ws.rowCount; row += 1) {
    const text = rowText(ws, row).toUpperCase();
    if (labels.every((label) => text.includes(label))) return row;
  }
  return null;
}

function rowText(ws: WorksheetLike, row: number): string {
  const values: string[] = [];
  for (let col = 1; col <= ws.columnCount; col += 1) {
    values.push(cellText(ws.getCell(row, col).value));
  }
  return values.join(" ");
}

function parseNumber(value: string): number {
  const match = value.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function parseTeacherSheet(ws: WorksheetLike, warnings: string[]): ImportTeacher[] {
  const header = findHeaderRow(ws, ["NAME", "DESIGNATION", "SHORT"]);
  if (!header) return [];

  const teachers: ImportTeacher[] = [];
  for (let row = header + 1; row <= ws.rowCount; row += 1) {
    const serialText = cellText(ws.getCell(row, 1).value);
    const full_name = normalizeSpaces(cellText(ws.getCell(row, 2).value));
    const designation = normalizeSpaces(cellText(ws.getCell(row, 3).value));
    const code = normalizeSpaces(cellText(ws.getCell(row, 4).value)).toUpperCase();
    if (!full_name || !designation || !code || code === "SHORT NAME") continue;
    teachers.push({
      serial_no: parseNumber(serialText) || null,
      code,
      full_name,
      designation,
      category: categoryFromDesignation(designation),
      subject: subjectFromText(designation),
      max_main_periods: 24,
      max_remedial: 0,
      max_evening: 0,
      is_active: true,
      notes: "Imported from Excel staff short-name sheet",
    });
  }

  if (teachers.length === 0) warnings.push(`No teachers found in sheet "${ws.name}".`);
  return teachers;
}

function parseWorkloadSheet(
  ws: WorksheetLike,
  existing: ImportTeacher[],
  warnings: string[],
  reviews: WorkloadReview[],
): ImportTeacher[] {
  const header = findHeaderRow(ws, ["NAME", "DESIGNATION", "PERIODS"]);
  if (!header) return [];

  const byName = new Map(existing.map((teacher) => [normalizeName(teacher.full_name), teacher]));
  const updates: ImportTeacher[] = [];

  for (let row = header + 1; row <= ws.rowCount; row += 1) {
    const fullName = normalizeSpaces(cellText(ws.getCell(row, 2).value));
    const designation = normalizeSpaces(cellText(ws.getCell(row, 3).value));
    if (!fullName || !designation || fullName.toUpperCase() === "NAME") continue;
    const current = byName.get(normalizeName(fullName));
    // The coded staff roster is authoritative; spelling variants need review, not new identities.
    if (!current && existing.length > 0 && categoryFromDesignation(designation) !== "Admin") {
      const warning = `Workload row ${row} in "${ws.name}": "${fullName}" needs a staff match. Choose a teacher or explicitly skip this workload row.`;
      warnings.push(warning);
      reviews.push({
        name: fullName,
        source: ws.name,
        row,
        main: parseNumber(cellText(ws.getCell(row, 4).value)),
        remedial: parseNumber(cellText(ws.getCell(row, 5).value)),
        evening: parseNumber(cellText(ws.getCell(row, 6).value)),
        warning,
      });
      continue;
    }
    const main = parseNumber(cellText(ws.getCell(row, 4).value));
    const remedial = parseNumber(cellText(ws.getCell(row, 5).value));
    const evening = parseNumber(cellText(ws.getCell(row, 6).value));
    updates.push({
      serial_no: parseNumber(cellText(ws.getCell(row, 1).value)) || current?.serial_no || null,
      code: current?.code ?? codeFromName(fullName),
      full_name: current?.full_name ?? fullName,
      designation: current?.designation ?? designation,
      category: current?.category ?? categoryFromDesignation(designation),
      subject: current?.subject ?? subjectFromText(designation),
      max_main_periods: main || current?.max_main_periods || 24,
      max_remedial: remedial || current?.max_remedial || 0,
      max_evening: evening || current?.max_evening || 0,
      is_active: true,
      notes: "Imported from Excel workload sheet",
    });
  }

  return updates;
}

function codeFromName(name: string): string {
  return normalizeSpaces(name)
    .split(" ")
    .map((part) => part[0])
    .join("")
    .replace(/[^A-Z]/gi, "")
    .toUpperCase()
    .slice(0, 6);
}

function parseClassTeacherSheet(
  ws: WorksheetLike,
  teachers: ImportTeacher[],
): { classes: ImportClass[]; warnings: string[] } {
  let header: number | null = null;
  for (let row = 1; row <= ws.rowCount; row++) {
    if (
      /^CLASS$/i.test(cellText(ws.getCell(row, 2).value)) &&
      /TEACHER/i.test(cellText(ws.getCell(row, 3).value))
    ) {
      header = row;
      break;
    }
  }
  if (!header) return { classes: [], warnings: [] };

  const teacherByName = new Map(
    teachers.map((teacher) => [normalizeName(teacher.full_name), teacher]),
  );
  const classes: ImportClass[] = [];
  const warnings: string[] = [];

  for (let row = header + 1; row <= ws.rowCount; row += 1) {
    const name = normalizeClassName(cellText(ws.getCell(row, 2).value));
    const teacherName = normalizeSpaces(cellText(ws.getCell(row, 3).value));
    if (!name) continue;
    const teacher = teacherByName.get(normalizeName(teacherName));
    if (teacherName && !teacher) {
      warnings.push(
        `Class teacher "${teacherName}" for ${name} was not matched to a teacher code.`,
      );
    }
    classes.push({
      name,
      group_type: classGroup(name),
      stream: classStream(name),
      display_order: classOrder(name),
      class_teacher_id: null,
      class_teacher_code: teacher?.code ?? null,
      class_teacher_name: teacherName || null,
    });
  }

  return { classes, warnings };
}

function identifySubject(value: string): string | null {
  const found = subjectAliases.find(([regex]) => regex.test(value));
  return found?.[1] ?? null;
}

function teacherCodeFromAssignment(value: string, teacherCodes: Set<string>): string | null {
  if (/\b(?:TGT|PGT|PRT)\s*[-�]\s*[A-Z]/i.test(value)) return null;
  const matches = Array.from(value.toUpperCase().matchAll(/\b[A-Z]{2,5}\b/g)).map(
    (match) => match[0],
  );
  const reversed = matches.reverse();
  const knownCode = reversed.find((code) => teacherCodes.has(code));
  if (knownCode) return knownCode;
  return reversed.find((code) => !nonTeacherCodes.has(code)) ?? null;
}

function classNameInCells(
  ws: WorksheetLike,
  row: number,
  startCol: number,
  endCol: number,
): string | null {
  for (let col = startCol; col <= endCol; col += 1) {
    const className = normalizeClassName(cellText(ws.getCell(row, col).value));
    if (className) return className;
  }
  return null;
}

export function parseAssignmentParts(
  value: string,
  codes: Set<string>,
): Array<{ subject: string; teacher_code: string | null }> {
  const paired = value.trim().match(/^([^()]+)\(([^()]+)\)\s*$/);
  if (paired && paired[1].includes("/") && paired[2].includes("/")) {
    const names = paired[1].split("/").map((name) => identifySubject(name));
    const teachers = paired[2].split("/").map((code) => code.trim().toUpperCase());
    if (names.length === teachers.length && names.every(Boolean)) {
      return names.map((subject, i) => ({ subject: subject!, teacher_code: teachers[i] }));
    }
    return [];
  }
  const segments = value.split(/(?<=\))\s*\/\s*/);
  if (segments.length > 1)
    return segments.flatMap((segment) => parseAssignmentParts(segment, codes));
  const subject = identifySubject(value);
  if (!subject) return [];
  const teacher_code = /\((?:TGT|PGT)[- ]/i.test(value)
    ? null
    : teacherCodeFromAssignment(value, codes);
  return [{ subject, teacher_code }];
}

function parseClassTimetableSheet(
  ws: WorksheetLike,
  teacherCodes: Set<string>,
  warnings: string[],
): { classes: ImportClass[]; subjects: ImportSubject[]; mappings: ImportMapping[] } {
  const classes: ImportClass[] = [];
  const subjects: ImportSubject[] = [];
  const mappingCounts = new Map<string, ImportMapping>();
  let currentClass: string | null = null;

  for (let row = 1; row <= ws.rowCount; row += 1) {
    const className = classNameInCells(ws, row, 1, 3);
    if (className) {
      currentClass = className;
      classes.push({
        name: className,
        group_type: classGroup(className),
        stream: classStream(className),
        display_order: classOrder(className),
        class_teacher_id: null,
      });
      continue;
    }

    const day = cellText(ws.getCell(row, 1).value).toUpperCase();
    if (!currentClass || !/^(MON|TUE|WED|THU|FRI|SAT)/.test(day)) continue;

    for (let col = 2; col <= Math.min(ws.columnCount, 10); col += 1) {
      const assignment = cellText(ws.getCell(row, col).value);
      if (!assignment || /RECESS|BREAK/i.test(assignment)) continue;
      const parts = parseAssignmentParts(assignment, teacherCodes);
      if (!parts.length) {
        warnings.push(
          `Unrecognized assignment in ${ws.name}, row ${row}, column ${col}: ${assignment}`,
        );
        continue;
      }
      const parallel_group =
        parts.length > 1
          ? parts
              .map((p) => p.subject)
              .sort()
              .join(" + ")
          : "";
      for (const { subject, teacher_code } of parts) {
        subjects.push(makeSubject(subject));

        const key = `${currentClass}::${subject}::${teacher_code ?? ""}::${parallel_group}`;
        const existing = mappingCounts.get(key);
        mappingCounts.set(key, {
          parallel_group,
          class_name: currentClass,
          subject_name: subject,
          teacher_code,
          periods_per_week: (existing?.periods_per_week ?? 0) + 1,
        });
      }
    }
  }

  return { classes, subjects, mappings: Array.from(mappingCounts.values()) };
}

function parseClasswiseMatrixSheet(
  ws: WorksheetLike,
  teacherCodes: Set<string>,
): { classes: ImportClass[]; subjects: ImportSubject[]; mappings: ImportMapping[] } {
  if (!rowText(ws, 2).toUpperCase().includes("CLASSWISE")) {
    return { classes: [], subjects: [], mappings: [] };
  }

  const classes: ImportClass[] = [];
  const subjects: ImportSubject[] = [];
  const mappingCounts = new Map<string, ImportMapping>();

  for (let row = 1; row <= ws.rowCount; row += 1) {
    const className = normalizeClassName(cellText(ws.getCell(row, 2).value));
    if (!className) continue;
    classes.push({
      name: className,
      group_type: classGroup(className),
      stream: classStream(className),
      display_order: classOrder(className),
      class_teacher_id: null,
    });

    for (let col = 3; col <= Math.min(ws.columnCount, 11); col += 1) {
      const assignment = cellText(ws.getCell(row, col).value);
      const subject = identifySubject(assignment);
      if (!subject) continue;
      subjects.push(makeSubject(subject));
      const periods = countEncodedDays(assignment);
      const teacher_code = teacherCodeFromAssignment(assignment, teacherCodes);
      const key = `${className}::${subject}::${teacher_code ?? ""}`;
      const existing = mappingCounts.get(key);
      mappingCounts.set(key, {
        class_name: className,
        subject_name: subject,
        teacher_code,
        periods_per_week: (existing?.periods_per_week ?? 0) + periods,
      });
    }
  }

  return { classes, subjects, mappings: Array.from(mappingCounts.values()) };
}

function countEncodedDays(value: string): number {
  const matches = Array.from(value.matchAll(/\(([\d,\-\s]+)\)/g));
  const dayTokens = matches.flatMap((match) => match[1].split(","));
  const days = new Set<number>();
  for (const token of dayTokens) {
    const [start, end] = token.split("-").map((part) => Number(part.trim()));
    if (!Number.isFinite(start)) continue;
    if (Number.isFinite(end)) {
      for (let day = start; day <= end; day += 1) days.add(day);
    } else {
      days.add(start);
    }
  }
  return Math.max(1, days.size);
}

export async function parseSchoolExcelFiles(files: File[]): Promise<SchoolImportDraft> {
  const { default: ExcelJS } = await import("exceljs");
  const teachers: ImportTeacher[] = [];
  const classes: ImportClass[] = [];
  const subjects: ImportSubject[] = [];
  const mappings: ImportMapping[] = [];
  const warnings: string[] = [];

  const workload_reviews: WorkloadReview[] = [];
  const sheets: WorksheetLike[] = [];
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      throw new Error(
        `"${file.name}" is not an .xlsx workbook. Convert it to .xlsx before uploading.`,
      );
    }
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const workbookSheets = workbook.worksheets as WorksheetLike[];
    const supported = workbookSheets.some(
      (ws) =>
        findHeaderRow(ws, ["NAME", "DESIGNATION", "SHORT"]) ||
        /CLASS TT|CLASSWISE/i.test(ws.name) ||
        findHeaderRow(ws, ["CLASS", "TEACHER"]),
    );
    if (!supported)
      warnings.push(
        `File "${file.name}": no supported school-record table found. Duty, weekly-off and supervision formats require Phase 5; no records from this file will be saved.`,
      );
    sheets.push(...workbookSheets);
  }
  for (const ws of sheets) {
    if (findHeaderRow(ws, ["NAME", "DESIGNATION", "SHORT"])) {
      const parsed = parseTeacherSheet(ws, warnings);
      for (const teacher of parsed) {
        if (teachers.some((existing) => existing.code === teacher.code))
          warnings.push(
            `Duplicate teacher code ${teacher.code} in ${ws.name}; review the merged teacher record.`,
          );
        teachers.push(teacher);
      }
    }
  }
  for (const ws of sheets) {
    if (ws.name.toUpperCase().includes("WORK")) {
      teachers.push(...parseWorkloadSheet(ws, teachers, warnings, workload_reviews));
    }
  }
  if (!teachers.length)
    warnings.push(
      "No staff roster found. Upload the staff short-name workbook alongside this timetable to resolve teacher codes; names will not be invented.",
    );
  const teacherCodes = new Set(teachers.map((teacher) => teacher.code));
  const hasDetailedTimetable = sheets.some((ws) => ws.name.toUpperCase().includes("CLASS TT"));
  for (const ws of sheets) {
    const classTeacher = parseClassTeacherSheet(ws, teachers);
    classes.push(...classTeacher.classes);
    warnings.push(...classTeacher.warnings);

    if (ws.name.toUpperCase().includes("CLASS TT")) {
      const parsed = parseClassTimetableSheet(ws, teacherCodes, warnings);
      classes.push(...parsed.classes);
      subjects.push(...parsed.subjects);
      mappings.push(...parsed.mappings);
    }

    if (ws.name.toUpperCase().includes("CLASSWISE")) {
      if (hasDetailedTimetable) {
        warnings.push(
          `Skipped summary sheet "${ws.name}" because a detailed CLASS TT sheet was supplied. Staff and workload sheets are still read; weekly assignments come from the detailed timetable.`,
        );
        continue;
      }
      const parsed = parseClasswiseMatrixSheet(ws, teacherCodes);
      classes.push(...parsed.classes);
      subjects.push(...parsed.subjects);
      mappings.push(...parsed.mappings);
    }
  }

  const mergedMappings = Array.from(
    mappings
      .reduce((acc, item) => {
        const key = `${item.class_name}::${item.subject_name}::${item.teacher_code ?? ""}::${item.parallel_group ?? ""}`;
        const existing = acc.get(key);
        if (
          existing &&
          (existing.teacher_code !== item.teacher_code ||
            existing.periods_per_week !== item.periods_per_week)
        ) {
          warnings.push(
            `Conflicting assignment for ${item.class_name} / ${item.subject_name}: ${existing.teacher_code} (${existing.periods_per_week}) versus ${item.teacher_code} (${item.periods_per_week}). Review before saving.`,
          );
        }
        if (!existing) {
          acc.set(key, item);
        }
        return acc;
      }, new Map<string, ImportMapping>())
      .values(),
  ).sort(
    (a, b) =>
      a.class_name.localeCompare(b.class_name) || a.subject_name.localeCompare(b.subject_name),
  );

  return {
    teachers: mergeByKey(teachers, (teacher) => teacher.code).sort(
      (a, b) => (a.serial_no ?? 999) - (b.serial_no ?? 999) || a.code.localeCompare(b.code),
    ),
    classes: mergeByKey(
      [
        ...classes.filter((item) => !item.class_teacher_name),
        ...classes.filter((item) => item.class_teacher_name),
      ],
      (item) => item.name,
    ).sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)),
    subjects: mergeByKey(
      [...subjects, ...mergedMappings.map((item) => makeSubject(item.subject_name))],
      (item) => item.name,
    ).sort((a, b) => a.name.localeCompare(b.name)),
    workload_reviews,
    mappings: mergedMappings,
    warnings,
  };
}

export function validateImportDraft(draft: SchoolImportDraft): string[] {
  const errors: string[] = [];
  if (draft.workload_reviews?.length)
    errors.push(
      `Resolve or skip ${draft.workload_reviews.length} workload name matches before importing.`,
    );
  if (
    !draft.teachers.length &&
    !draft.classes.length &&
    !draft.subjects.length &&
    !draft.mappings.length
  )
    errors.push("No supported records to import.");
  const codes = new Set(draft.teachers.map((t) => t.code));
  const classes = new Set(draft.classes.map((c) => c.name));
  const subjects = new Set(draft.subjects.map((s) => s.name));
  for (const [label, rows, key] of [
    ["Teachers", draft.teachers, "code"],
    ["Classes", draft.classes, "name"],
    ["Subjects", draft.subjects, "name"],
  ] as const) {
    const seen = new Set<string>();
    rows.forEach((row, i) => {
      const value = String((row as Record<string, unknown>)[key] ?? "").trim();
      if (!value || seen.has(value))
        errors.push(`${label} row ${i + 1}: missing or duplicate ${key} ${value}.`);
      seen.add(value);
    });
  }
  draft.teachers.forEach((t, i) => {
    if (!t.full_name?.trim() || !t.designation?.trim() || !t.subject?.trim())
      errors.push(`Teacher row ${i + 1}: name, designation and subject are required.`);
    for (const key of ["max_main_periods", "max_remedial", "max_evening"] as const) {
      if (!Number.isInteger(t[key]) || Number(t[key]) < 0)
        errors.push(`Teacher ${t.code}: invalid ${key}.`);
    }
  });
  draft.classes.forEach((c) => {
    if (c.class_teacher_name && !c.class_teacher_code)
      errors.push(`Class ${c.name}: select a code for class teacher ${c.class_teacher_name}.`);
    if (c.class_teacher_code && !codes.has(c.class_teacher_code))
      errors.push(`Class ${c.name}: unknown class teacher ${c.class_teacher_code}.`);
  });
  const seen = new Set<string>();
  draft.mappings.forEach((m, i) => {
    const key = `${m.class_name}::${m.subject_name}::${m.teacher_code ?? ""}::${m.parallel_group ?? ""}`;
    if (seen.has(key)) errors.push(`Assignment row ${i + 1}: duplicate ${key}.`);
    seen.add(key);
    if (!classes.has(m.class_name) || !subjects.has(m.subject_name))
      errors.push(`Assignment row ${i + 1}: unknown class or subject.`);
    if (!m.teacher_code || !codes.has(m.teacher_code))
      errors.push(
        `Assignment row ${i + 1} (${key}): unknown teacher ${m.teacher_code ?? "(empty)"}.`,
      );
    if (!Number.isInteger(m.periods_per_week) || m.periods_per_week < 1)
      errors.push(`Assignment row ${i + 1}: periods must be a positive integer.`);
  });
  const groups = new Map<string, Map<string, number>>();
  for (const m of draft.mappings) {
    if (!m.parallel_group) continue;
    const key = m.class_name + "::" + m.parallel_group;
    const group = groups.get(key) ?? new Map<string, number>();
    group.set(m.subject_name, (group.get(m.subject_name) ?? 0) + m.periods_per_week);
    groups.set(key, group);
  }
  for (const [key, group] of groups) {
    if (group.size < 2 || new Set(group.values()).size !== 1)
      errors.push(`Parallel group ${key}: needs at least two subjects with equal weekly counts.`);
  }
  return errors;
}

export async function importDraftToSupabase(draft: SchoolImportDraft): Promise<ImportResult> {
  const errors = validateImportDraft(draft);
  if (errors.length) throw new Error(errors.join("\n"));
  const { data, error } = await supabase.rpc("import_school_data", {
    draft: JSON.parse(JSON.stringify(draft)),
  });
  if (error) throw new Error(error.message);
  return data as unknown as ImportResult;
}

export type DirectoryDraft = {
  teachers: { code: string; full_name: string }[];
  classes: { name: string }[];
};

export async function readDirectory(files: File[]): Promise<DirectoryDraft> {
  const { default: ExcelJS } = await import("exceljs");
  const teachers = new Map<string, DirectoryDraft["teachers"][number]>();
  const names = new Set<string>();
  for (const file of files) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await file.arrayBuffer());
    for (const ws of book.worksheets) {
      let nameCol = 0,
        codeCol = 0,
        classCol = 0;
      ws.eachRow((row) => {
        const values = new Map<string, number>();
        row.eachCell((cell, col) =>
          values.set(normalizeSpaces(cellText(cell.value)).toUpperCase(), col),
        );
        const n = values.get("NAME") ?? values.get("TEACHER NAME") ?? values.get("FULL NAME");
        const c =
          values.get("SHORT NAME") ??
          values.get("SHORT FORM") ??
          values.get("TEACHER CODE") ??
          values.get("CODE");
        if (n && c) {
          nameCol = n;
          codeCol = c;
          return;
        }
        if (nameCol) {
          const full_name = normalizeSpaces(cellText(row.getCell(nameCol).value));
          const code = cellText(row.getCell(codeCol).value).trim().toUpperCase();
          if ((full_name || code) && full_name !== code)
            teachers.set(JSON.stringify([code, full_name]), { code, full_name });
          return;
        }
        const header = values.get("CLASS") ?? values.get("CLASS NAME");
        if (header) classCol = header;
        const first = cellText(row.getCell(1).value).trim();
        const raw = /^CLASS[- :]/i.test(first)
          ? first
          : classCol
            ? cellText(row.getCell(classCol).value)
            : /CLASSWISE/i.test(ws.name)
              ? cellText(row.getCell(2).value)
              : "";
        const name = normalizeClassName(raw);
        if (name) names.add(name);
      });
    }
  }
  return {
    teachers: [...teachers.values()],
    classes: [...names].sort((a, b) => classOrder(a) - classOrder(b)).map((name) => ({ name })),
  };
}

export function directoryErrors(d: DirectoryDraft) {
  const errors: string[] = [];
  const codes = new Set<string>(),
    names = new Set<string>();
  if (!d.teachers.length && !d.classes.length)
    errors.push("No teachers or classes found. Select a staff list or class timetable.");
  d.teachers.forEach((t, i) => {
    const code = t.code.trim().toUpperCase();
    if (!code || !t.full_name.trim() || codes.has(code))
      errors.push(`Teacher row ${i + 1} needs a name and a unique short form.`);
    codes.add(code);
  });
  d.classes.forEach((c, i) => {
    const name = normalizeClassName(c.name);
    if (!name || names.has(name))
      errors.push(`Class row ${i + 1} needs a valid, unique class name.`);
    if (name) names.add(name);
  });
  return errors;
}

export async function saveDirectory(d: DirectoryDraft) {
  const errors = directoryErrors(d);
  if (errors.length) throw new Error(errors.join(" "));
  const [staff, classes] = await Promise.all([
    supabase.from("teachers").select("*"),
    supabase.from("classes").select("name"),
  ]);
  if (staff.error || classes.error) throw new Error(staff.error?.message ?? classes.error?.message);
  const existing = new Map(staff.data.map((t) => [t.code.toUpperCase(), t]));
  const known = new Set(classes.data.map((c) => c.name.toUpperCase()));
  const teachers = d.teachers.map((t) => {
    const code = t.code.trim().toUpperCase(),
      full_name = t.full_name.trim();
    const old = existing.get(code);
    return old
      ? { ...old, full_name }
      : {
          code,
          full_name,
          designation: "",
          subject: "",
          category: "TGT",
          max_main_periods: 0,
          max_remedial: 0,
          max_evening: 0,
        };
  });
  const newClasses = d.classes
    .map((c) => normalizeClassName(c.name)!)
    .filter((name) => !known.has(name))
    .map((name) => ({
      name,
      group_type: classGroup(name),
      stream: classStream(name),
      display_order: classOrder(name),
    }));
  const { error } = await supabase.rpc("import_school_data", {
    draft: JSON.parse(
      JSON.stringify({ teachers, classes: newClasses, subjects: [], mappings: [] }),
    ),
  });
  if (error) throw new Error(error.message);
  return { teachers: teachers.length, classes: newClasses.length };
}


// Detailed historical timetable imports are distinct from directory-only imports.
export async function readHistoricalImport(files: File[]) {
  const { default: ExcelJS } = await import("exceljs");
  const { parseHistoricalRows } = await import("./historical-import");
  let timetable: unknown[][] | undefined, roster: unknown[][] | undefined;
  for (const file of files) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await file.arrayBuffer());
    for (const sheet of book.worksheets) {
      const name = normalizeSpaces(sheet.name).toUpperCase();
      if (name !== "CLASS TT" && !["SHOT CUT NAMES OF STAFF","SHORT CUT NAMES OF STAFF"].includes(name)) continue;
      // Some workbooks include the same roster twice; identical copies are safe.
      const rows = Array.from({length:sheet.rowCount}, (_,i)=>Array.from({length:sheet.columnCount},(_,j)=>cellText(sheet.getCell(i+1,j+1).value)));
      const same = (a: unknown[][] | undefined) => !a || JSON.stringify(a) === JSON.stringify(rows);
      if (name === "CLASS TT") {
        if (!same(timetable)) throw Error("Select one class timetable workbook at a time.");
        timetable = rows;
      } else {
        if (!same(roster)) throw Error("Select one staff short-code workbook at a time.");
        roster = rows;
      }
    }
  }
  if (!timetable) return null;
  if (!roster) throw Error("Select both the CLASS TT workbook and the staff short-code workbook together.");
  return parseHistoricalRows({timetable,roster});
}

export async function saveHistoricalImport(d: import("./historical-import").HistoricalDraft, useUploadedRoster: boolean) {
  const { historicalErrors } = await import("./historical-import");
  const errors = historicalErrors(d);
  if (errors.length) throw Error(errors.join(" "));
  const [staff,subjects] = await Promise.all([supabase.from("teachers").select("*"),supabase.from("subjects").select("*")]);
  if (staff.error || subjects.error) throw Error(staff.error?.message ?? subjects.error?.message);
  const existing = new Map(staff.data.map(t=>[t.code,t]));
  const teachers = d.teachers.map(t=>{
    const old=existing.get(t.code);
    return {...old,code:t.code,full_name:t.full_name.trim(),designation:t.designation,
      category:categoryFromDesignation(t.designation),subject:t.subjects.join("; "),is_active:true,
      max_main_periods:36,max_remedial:5,max_evening:4};
  });
  const draft = {teachers,classes:d.classes.map(c=>({...c,group_type:classGroup(c.name),stream:classStream(c.name),display_order:classOrder(c.name)})),
    subjects:d.subjects.map(name=>subjects.data.find(s=>s.name===name) ?? makeSubject(name)),mappings:d.mappings,warnings:d.warnings,
    replace_curriculum:true,use_uploaded_roster:useUploadedRoster};
  const {data,error}=await supabase.rpc("import_school_data",{draft:JSON.parse(JSON.stringify(draft))});
  if (error) throw Error(error.message);
  return data as unknown as ImportResult;
}

export async function saveStandardImport(d: import("./standard-import").StandardDraft,useRoster:boolean):Promise<ImportResult>{
 const {standardErrors}=await import("./standard-import");const errors=standardErrors(d);if(errors.length)throw Error(errors.join("; "));
 // Directory-only class updates must not accidentally remove existing class teachers.
 if(!d.replace_curriculum&&d.classes.length){const {data,error}=await supabase.from("classes").select("name,class_teacher_id");if(error)throw Error(error.message);const existing=new Set(data.filter(c=>c.class_teacher_id).map(c=>c.name));if(d.classes.some(c=>existing.has(c.name)&&!c.class_teacher_code))throw Error("Supply the current class teacher code for existing assigned classes.");}
 const {data,error}=await supabase.rpc("import_school_data",{draft:JSON.parse(JSON.stringify({...d,use_uploaded_roster:d.replace_curriculum&&useRoster}))});if(error)throw Error(error.message);return data as unknown as ImportResult;
}
