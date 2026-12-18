import assert from "node:assert/strict";
import { readFile, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";
import ExcelJS from "exceljs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const sourcePath = process.argv[2];
assert.ok(sourcePath, "Pass the class timetable XLSX path");
const bundle = path.resolve("node_modules/.cache/class-timetable-test/parser.mjs");
await mkdir(path.dirname(bundle), { recursive: true });
try {
  await build({
    entryPoints: ["src/lib/excel-import.ts"],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });
  const { parseSchoolExcelFiles, parseAssignmentParts, validateImportDraft } = await import(
    pathToFileURL(bundle).href
  );
  assert.deepEqual(parseAssignmentParts("MATHS/HIN (RST/HP)", new Set()), [
    { subject: "Mathematics", teacher_code: "RST" },
    { subject: "Hindi", teacher_code: "HP" },
  ]);
  assert.deepEqual(parseAssignmentParts("BIO/PE (ST/JBP)", new Set()), [
    { subject: "Biology", teacher_code: "ST" },
    { subject: "PE", teacher_code: "JBP" },
  ]);
  assert.equal(parseAssignmentParts("B.S. (NKS)", new Set())[0].subject, "Business Studies");
  assert.equal(parseAssignmentParts("SKILL(IT) (BTC)", new Set())[0].subject, "Skill/IT");
  assert.equal(parseAssignmentParts("HC (BDS)", new Set())[0].subject, "Handicraft");
  assert.equal(parseAssignmentParts("HIN (TGT-HIN)", new Set())[0].teacher_code, null);
  const bytes = await readFile(sourcePath);
  const draft = await parseSchoolExcelFiles([new File([bytes], path.basename(sourcePath))]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet("CLASS TT");
  assert.ok(sheet);
  let occupied = 0,
    parallel = 0,
    blanks = 0;
  for (let row = 1; row <= sheet.rowCount; row++) {
    if (!/^(MON|TUE|WED|THU|FRI|SAT)/.test(sheet.getCell(row, 1).text)) continue;
    for (const col of [2, 3, 4, 5, 6, 8, 9, 10]) {
      const value = sheet.getCell(row, col).text.trim();
      if (!value) {
        blanks++;
        continue;
      }
      occupied++;
      if (/^(MATHS\/HIN|BIO\/PE|PHY\/CHEM)\s*\(/.test(value)) parallel++;
    }
  }
  assert.equal(draft.classes.length, 14);
  assert.equal(occupied + blanks, 14 * 6 * 8);
  assert.equal(
    draft.mappings.reduce((n, m) => n + m.periods_per_week, 0),
    occupied + parallel,
    "Every main-period cell and each parallel subject must be accounted for",
  );
  const get = (cls, sub, code) =>
    draft.mappings
      .filter((m) => m.class_name === cls && m.subject_name === sub && m.teacher_code === code)
      .reduce((n, m) => n + m.periods_per_week, 0);
  assert.equal(get("XI-SCI", "Mathematics", "RST"), 7);
  assert.equal(get("XI-SCI", "Hindi", "HP"), 7);
  assert.equal(get("XI-SCI", "Biology", "ST"), 8);
  assert.equal(get("XI-SCI", "PE", "JBP"), 9);
  assert.equal(get("VIII-A", "English", "GJ"), 3);
  assert.equal(get("VIII-A", "English", "DNM"), 3);
  assert.equal(draft.teachers.length, 0, "This workbook does not provide a coded staff roster");
  assert.ok(validateImportDraft(draft).length > 0, "Unresolved staff must block database import");
  if (process.argv[3]) {
    const rosterPath = process.argv[3];
    const rosterBytes = await readFile(rosterPath);
    const combined = await parseSchoolExcelFiles([
      new File([bytes], path.basename(sourcePath)),
      new File([rosterBytes], path.basename(rosterPath)),
    ]);
    const reverse = await parseSchoolExcelFiles([
      new File([rosterBytes], path.basename(rosterPath)),
      new File([bytes], path.basename(sourcePath)),
    ]);
    assert.deepEqual(
      combined.mappings,
      draft.mappings,
      "Roster workbook must not replace selected timetable counts",
    );
    assert.deepEqual(
      combined.mappings,
      reverse.mappings,
      "Upload order must not affect assignments",
    );
    assert.equal(combined.teachers.length, 33);
    assert.equal(combined.teachers.find((t) => t.code === "RST").full_name, "Dr R S Thakare");
    const known = new Set(combined.teachers.map((t) => t.code));
    const unmatched = [
      ...new Set(
        combined.mappings
          .filter((m) => !m.teacher_code || !known.has(m.teacher_code))
          .map((m) => m.teacher_code),
      ),
    ];
    console.log(
      JSON.stringify(
        {
          rosterTeachers: combined.teachers.length,
          unmatchedCodes: unmatched,
          validationErrors: validateImportDraft(combined),
        },
        null,
        2,
      ),
    );
  }
  console.log(
    JSON.stringify(
      {
        classes: draft.classes.length,
        subjects: draft.subjects.length,
        mappings: draft.mappings.length,
        occupied,
        parallel,
        blanks,
        totalSubjectPeriods: occupied + parallel,
        warnings: draft.warnings,
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS: paired subjects, exact workbook cell reconciliation, shared-teacher counts, missing-roster protection. No database writes.",
  );
} finally {
  await rm(bundle, { force: true });
}
