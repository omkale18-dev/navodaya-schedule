# Phase 2 implementation status

## Import correction workflow

The preview now includes dedicated “Fix teacher assignments” dropdowns and “Match workload names” controls. Management selects a roster teacher and explicitly applies a mismatched workload row, or skips that source row with a retained warning. Unresolved workload reviews block saving. Designation placeholders such as TGT-HIN are no longer interpreted as the code TGT, including in matrix imports.

Saving requires review acknowledgement, then “Review and import”, then “Confirm and save” in a confirmation dialog showing record totals and update behavior. “Back to editing” cancels without a database write. Reload and reselect source files to regenerate pending reviews after this update.

## Selected class timetable verification (2026-11-04)

Roster pairing verified using SHOT CUT NAMES OF STAFF from the companion workbook. All 31 staff codes are available (33 teacher records including workload administrators). When a detailed CLASS TT sheet is supplied, the companion CLASSWISE summary is explicitly skipped to prevent older counts from overriding the selected timetable. Both file orders produce identical assignments. Remaining unresolved references are HP, PK, FCSA and the VII-A TGT-HIN placeholder; these require school/user clarification, not guessed name matching.

The selected TIME TABLE2025-26-2-(01-04-2025-26).xlsx now reconciles all 14 classes, 671 occupied main-period cells, 52 paired-subject cells and one empty cell. The parser produces 723 subject-period entries across 196 teacher/subject mappings and 24 subjects. It reads paired subjects and corresponding teacher codes separately, recognizes B.S., HC and Skill/IT, and preserves different teachers' counts rather than retaining only the larger count. The dedicated test is scripts/test-class-timetable.mjs.

This workbook has no coded staff roster. Upload a roster alongside it to resolve teacher identities. Shared-subject teacher rows are deliberately retained and blocked by duplicate class/subject validation until the database model supports allocations across different teachers. Parallel subject counts are parsed, but their simultaneous scheduling relationship still needs configuration/persistence before scheduling acceptance. This is not a complete Phase 2 sign-off.

The supplied five workbooks are examples, not approved live school records. Teachers and assignments vary by school. No sample records were committed during this work.

Implemented: editable full previews of teachers, classes, subjects and assignments; review acknowledgement; downloadable review report; missing references, duplicate draft keys and invalid workload/period checks; upload-order-independent staff lookup; preservation of class teachers; source conflict warnings; atomic administrator-only database import.

The live database has the atomic_school_import migration. Its SQL is preserved in supabase/setup/atomic-school-import.sql. This function runs as the caller, retains RLS, and rolls the entire request back on error. The old sequential client writes were removed.

Verified: parser regression tests; five-example batch (33 teachers, 14 classes, 22 subjects, 183 mappings); duplicate/unknown-reference/invalid-period rejection; real database rollback after a later assignment fails; rejection of unauthenticated membership context. Database tests ran in rolled-back transactions.

Not yet accepted as Phase 2 complete:
- Browser interaction and reconciliation of complete school workbooks still need verification. A synthetic successful import/readback of teacher, class teacher, subject and periods passed inside a rolled-back transaction.
- The example batch contains 17 unresolved records and 132 warnings; these must not be treated as verified school records.
- Parser support is based on the example formats, not arbitrary school spreadsheet layouts. A configurable column-mapping workflow remains to be implemented.
- Alternate assignment sources still require manual reconciliation. Parallel/split subject cells need dedicated parsing and reconciliation tests.
- Duty and weekly-off files are reported as deferred to Phase 5, not imported.

Staff procedure: select the school's supported XLSX files together, inspect all four tables, correct references and values, review warnings, download the report, acknowledge review, then import. Existing records matching teacher codes or class/subject names are updated. Any database error rejects the entire import.
