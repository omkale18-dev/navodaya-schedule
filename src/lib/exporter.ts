// 6-sheet Excel exporter for JNV Satara timetable
import type ExcelJS from "exceljs";
import { DAYS, PERIODS_PER_DAY, type SlotAssignment, type Teacher, type ClassRow, type Subject } from "./generator";

const SCHOOL_HEADER = [
  "PM SHRI SCHOOL JAWAHAR NAVODAYA VIDYALAYA, SATARA",
  "(Ministry of Education, Govt. of India)",
];

type ExportInput = {
  yearLabel: string;
  classes: ClassRow[];
  teachers: Teacher[];
  subjects: Subject[];
  slots: SlotAssignment[];
};

function aoaWithHeader(title: string, body: any[][]): any[][] {
  return [
    [SCHOOL_HEADER[0]], [SCHOOL_HEADER[1]], [title], [],
    ...body, [],
    ["", "", "", "", "", "", "Class Teacher", "Vice Principal", "Principal"],
  ];
}

function periodHeaders() {
  return ["Day", ...Array.from({ length: PERIODS_PER_DAY }, (_, i) => `P${i + 1}`)];
}

function buildClassSheets(input: ExportInput): any[][] {
  const subjectById = new Map(input.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(input.teachers.map((t) => [t.id, t]));
  const rows: any[][] = [];
  for (const cls of input.classes) {
    rows.push([`Class: ${cls.name} (${cls.group_type} – ${cls.stream})`]);
    rows.push(periodHeaders());
    for (const day of DAYS) {
      const row: any[] = [day];
      for (let p = 1; p <= PERIODS_PER_DAY; p++) {
        const slot = input.slots.find(
          (s) => s.class_id === cls.id && s.day === day && s.period_number === p && s.slot_type === "main",
        );
        if (!slot) { row.push(""); continue; }
        const subj = slot.subject_id ? subjectById.get(slot.subject_id) : null;
        const t = slot.teacher_id ? teacherById.get(slot.teacher_id) : null;
        row.push(`${subj?.name ?? "-"}\n${t?.code ?? ""}`);
      }
      rows.push(row);
    }
    rows.push([]);
  }
  return aoaWithHeader("CLASS-WISE TIMETABLE", rows);
}

function buildTeacherSheets(input: ExportInput): any[][] {
  const subjectById = new Map(input.subjects.map((s) => [s.id, s]));
  const classById = new Map(input.classes.map((c) => [c.id, c]));
  const rows: any[][] = [];
  for (const t of input.teachers) {
    const has = input.slots.some((s) => s.teacher_id === t.id && s.slot_type === "main");
    if (!has) continue;
    rows.push([`Teacher: ${t.full_name} (${t.code}) — ${t.designation}`]);
    rows.push(periodHeaders());
    for (const day of DAYS) {
      const row: any[] = [day];
      for (let p = 1; p <= PERIODS_PER_DAY; p++) {
        const slot = input.slots.find(
          (s) => s.teacher_id === t.id && s.day === day && s.period_number === p && s.slot_type === "main",
        );
        if (!slot) { row.push(""); continue; }
        const subj = slot.subject_id ? subjectById.get(slot.subject_id) : null;
        const c = slot.class_id ? classById.get(slot.class_id) : null;
        row.push(`${c?.name ?? ""}\n${subj?.name ?? ""}`);
      }
      rows.push(row);
    }
    rows.push([]);
  }
  return aoaWithHeader("TEACHER-WISE TIMETABLE", rows);
}

function buildDayWise(input: ExportInput): any[][] {
  const subjectById = new Map(input.subjects.map((s) => [s.id, s]));
  const teacherById = new Map(input.teachers.map((t) => [t.id, t]));
  const rows: any[][] = [];
  for (const day of DAYS) {
    rows.push([`Day: ${day}`]);
    rows.push(["Class", ...Array.from({ length: PERIODS_PER_DAY }, (_, i) => `P${i + 1}`)]);
    for (const cls of input.classes) {
      const row: any[] = [cls.name];
      for (let p = 1; p <= PERIODS_PER_DAY; p++) {
        const slot = input.slots.find(
          (s) => s.class_id === cls.id && s.day === day && s.period_number === p && s.slot_type === "main",
        );
        if (!slot) { row.push(""); continue; }
        const subj = slot.subject_id ? subjectById.get(slot.subject_id) : null;
        const t = slot.teacher_id ? teacherById.get(slot.teacher_id) : null;
        row.push(`${subj?.name ?? ""} (${t?.code ?? ""})`);
      }
      rows.push(row);
    }
    rows.push([]);
  }
  return aoaWithHeader("DAY-WISE TIMETABLE", rows);
}

function buildRemedial(input: ExportInput): any[][] {
  const teacherById = new Map(input.teachers.map((t) => [t.id, t]));
  const rows: any[][] = [["Day", "Teacher Code", "Teacher Name", "Subject"]];
  for (const s of input.slots.filter((x) => x.slot_type === "remedial")) {
    const t = s.teacher_id ? teacherById.get(s.teacher_id) : null;
    rows.push([s.day, t?.code ?? "", t?.full_name ?? "", t?.subject ?? ""]);
  }
  return aoaWithHeader("REMEDIAL CLASSES", rows);
}

function buildEvening(input: ExportInput): any[][] {
  const teacherById = new Map(input.teachers.map((t) => [t.id, t]));
  const classById = new Map(input.classes.map((c) => [c.id, c]));
  const rows: any[][] = [["Day", "Class", "Supervising Teacher", "Code"]];
  for (const s of input.slots.filter((x) => x.slot_type === "evening")) {
    const t = s.teacher_id ? teacherById.get(s.teacher_id) : null;
    const c = s.class_id ? classById.get(s.class_id) : null;
    rows.push([s.day, c?.name ?? "", t?.full_name ?? "", t?.code ?? ""]);
  }
  return aoaWithHeader("EVENING STUDY SUPERVISION", rows);
}

function buildWorkload(input: ExportInput): any[][] {
  const rows: any[][] = [["Code", "Name", "Designation", "Main", "Remedial", "Evening", "Total", "Capacity"]];
  for (const t of input.teachers) {
    const main = input.slots.filter((s) => s.teacher_id === t.id && s.slot_type === "main").length;
    const rem = input.slots.filter((s) => s.teacher_id === t.id && s.slot_type === "remedial").length;
    const eve = input.slots.filter((s) => s.teacher_id === t.id && s.slot_type === "evening").length;
    rows.push([t.code, t.full_name, t.designation, main, rem, eve, main + rem + eve, t.max_main_periods]);
  }
  return aoaWithHeader("WORKLOAD SUMMARY", rows);
}

function createWorksheet(workbook: ExcelJS.Workbook, name: string, rows: any[][]) {
  const worksheet = workbook.addWorksheet(name);
  for (const row of rows) {
    worksheet.addRow(row);
  }
  const maxColumns = rows.reduce((max, row) => Math.max(max, row.length), 0);
  worksheet.columns = Array.from({ length: maxColumns }, () => ({ width: 16 }));
  return worksheet;
}

export async function exportTimetableXlsx(input: ExportInput): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const sheets: [string, any[][]][] = [
    ["Class Timetable", buildClassSheets(input)],
    ["Teacher Timetable", buildTeacherSheets(input)],
    ["Day-wise", buildDayWise(input)],
    ["Remedial", buildRemedial(input)],
    ["Evening Study", buildEvening(input)],
    ["Workload", buildWorkload(input)],
  ];
  for (const [name, rows] of sheets) {
    createWorksheet(wb, name, rows);
  }
  const wbout = await wb.xlsx.writeBuffer();
  return new Blob([wbout], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
