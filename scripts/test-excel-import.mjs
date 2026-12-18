import assert from "node:assert/strict";
import { readFile, mkdir, rm } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { build } from "esbuild";
import ExcelJS from "exceljs";

const directory = path.resolve("node_modules/.cache/excel-import-test");
await mkdir(directory, { recursive: true });
const bundle = path.join(directory, "parser.mjs");
try {
  await build({
    entryPoints: ["src/lib/excel-import.ts"],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  });
  const { parseSchoolExcelFiles, validateImportDraft } = await import(pathToFileURL(bundle).href);
  const workbook = new ExcelJS.Workbook();
  const roster = workbook.addWorksheet("Staff roster");
  const header = ["Sr. No.", "NAME", "DESIGNATION", "SHORT NAME"];
  roster.addRow(header);
  roster.addRow(header);
  for (let i = 1; i <= 31; i++) {
    roster.addRow([i, `Teacher ${i}`, "TGT-MATHS", `T${i}`]);
  }
  const workload = workbook.addWorksheet("work load");
  workload.addRow(["S.NO", "NAME", "DESIGNATION", "PERIODS", "REMEDIAL", "EVENING"]);
  workload.addRow([1, "Teacher 1", "TGT-MATHS", 30, 2, 1]);
  workload.addRow([2, "Teacher spelling variant", "TGT-MATHS", 28, 2, 1]);
  const bytes = await workbook.xlsx.writeBuffer();
  const draft = await parseSchoolExcelFiles([new File([bytes], "staff.xlsx")]);
  assert.equal(draft.teachers.length, 31);
  assert.equal(draft.teachers.find((teacher) => teacher.code === "T1").max_main_periods, 30);
  assert.equal(draft.teachers.at(-1).code, "T31");
  assert.ok(draft.warnings.some((warning) => warning.includes("Teacher spelling variant")));
  assert.equal(draft.workload_reviews.length, 1);
  assert.ok(validateImportDraft(draft).some((error) => error.includes("workload name")));
  assert.deepEqual(validateImportDraft({ ...draft, workload_reviews: [] }), []);
  const invalidDraft = structuredClone(draft);
  invalidDraft.teachers.push({ ...invalidDraft.teachers[0] });
  assert.ok(validateImportDraft(invalidDraft).some((error) => error.includes("duplicate")));
  invalidDraft.mappings.push({
    class_name: "Missing",
    subject_name: "Missing",
    teacher_code: "UNKNOWN",
    periods_per_week: 0,
  });
  const errors = validateImportDraft(invalidDraft);
  assert.ok(errors.some((error) => error.includes("unknown teacher")));
  assert.ok(errors.some((error) => error.includes("positive integer")));
  assert.ok(
    validateImportDraft({ teachers: [], classes: [], subjects: [], mappings: [], warnings: [] })
      .length,
  );
  await assert.rejects(parseSchoolExcelFiles([new File([bytes], "staff.xls")]), /not an .xlsx/);
  await assert.rejects(parseSchoolExcelFiles([new File(["invalid"], "broken.xlsx")]));
  console.log(
    "PASS: 31 roster teachers, repeated headers, workload updates, spelling warnings, invalid files.",
  );

  if (process.argv[2]) {
    const filePath = process.argv[2];
    const source = await readFile(filePath);
    const actual = await parseSchoolExcelFiles([new File([source], path.basename(filePath))]);
    const reference = new ExcelJS.Workbook();
    await reference.xlsx.load(source);
    const staff = reference.getWorksheet("SHOT CUT NAMES OF STAFF");
    assert.ok(staff, "Expected source staff sheet");
    const expectedCodes = [];
    for (let row = 6; row <= 36; row++) {
      const code = String(staff.getCell(row, 4).value).trim();
      expectedCodes.push(code);
      assert.ok(
        actual.teachers.some((teacher) => teacher.code === code),
        `Missing teacher ${code}`,
      );
    }
    assert.equal(
      new Set(actual.teachers.map((teacher) => teacher.code)).size,
      actual.teachers.length,
    );
    console.log(
      `PASS: actual workbook, all ${expectedCodes.length} staff codes present; ${actual.teachers.length} total including administrators; ${actual.warnings.length} review warnings. No database writes.`,
    );
    const directory = path.dirname(filePath);
    const names = [
      path.basename(filePath),
      "TIME TABLE2025-26-2-(01-04-2025-26).xlsx",
      "CLASS  Teacher LIST - 2025- 26.xlsx",
      "COMBINE  DUTY - 2025-26.xlsx",
      "MOD & WEEKLY OFF 2025-26.xlsx",
    ];
    const files = await Promise.all(
      names.map(async (name) => new File([await readFile(path.join(directory, name))], name)),
    );
    const together = await parseSchoolExcelFiles(files);
    const reversed = await parseSchoolExcelFiles([...files].reverse());
    assert.equal(together.teachers.length, reversed.teachers.length);
    assert.equal(together.classes.length, reversed.classes.length);
    assert.ok(together.classes.some((c) => c.class_teacher_name));
    assert.ok(together.warnings.some((w) => w.includes("Phase 5")));
    console.log(
      JSON.stringify({
        files: 5,
        teachers: together.teachers.length,
        classes: together.classes.length,
        subjects: together.subjects.length,
        mappings: together.mappings.length,
        warnings: together.warnings.length,
        validationErrors: validateImportDraft(together).length,
      }),
    );
  }
} finally {
  await rm(bundle, { force: true });
}
