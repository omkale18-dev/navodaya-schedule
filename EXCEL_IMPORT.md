# Website Excel import

For testing, use the disposable Supabase school project and the feature branch. Apply the migrations once (existing test projects need `supabase/migrations/20261224000000_reviewed_curriculum_import.sql` and `supabase/migrations/20261228000000_import_daily_patterns.sql`).

1. Open **Import**. Select the workbook containing **CLASS TT** and the workbook containing **SHOT CUT NAMES OF STAFF** together.
2. Review the names, weekly subject requirements, inferred daily and fixed-period patterns, qualified teacher pools for missing codes, and proposed workload limits.
3. Confirm the import. Uploaded classes' curriculum is replaced atomically; other class records and saved schedules are not deleted. The optional uploaded-roster setting deactivates other teachers, without deleting them, and requires all existing classes in the upload.
4. Go to **Generate**, confirm staff and duty eligibility, student groups and calendar, then generate and review the schedule.

The existing directory-only import remains available for staff lists without CLASS TT. The detailed import supports the historical workbook layout (eight academic positions per day, six days per class); unsupported cells or incomplete classes are rejected rather than silently dropped. Blank academic positions are not source assignments. Weekly workload caps (36 academic, 5 remedial, 4 evening) and gender/duty suggestions are provisional, not historical facts. Unknown staff codes are retained with reviewed candidate pools rather than invented identities.

The existing historical CLI is a developer-only reference until browser acceptance is complete. Normal use does not require its generated SQL or JSON, or the synthetic seed script.

The new daily patterns are stored inside the existing reviewed allocation JSON. Previous imports did not retain placements, so re-import the original workbooks once, or set the rules manually in Generate → Curriculum. Start a fresh regular draft from current records, rather than reusing a previously saved setup. Historical slots are references; the engine is free to move them.

## Current school directory
Apply `20261229000000_active_school_directory.sql` after the earlier scheduling/import migrations. Re-import the two original school workbooks with **Use only uploaded teachers, classes and subjects for new schedules** checked. This is an explicit whole-school replacement of active records, not deletion: unlisted records become inactive, imported curriculum replaces the uploaded class mappings, and saved timetable snapshots remain intact. Partial imports are additive. Teacher directory has an optional inactive-record filter; classes, subjects, dashboard and new scheduling inputs use active records. Fresh migration installs no longer seed names or classes. If no academic year exists, enter one in Generate. A schema/data revision change means the old draft is still viewable but a fresh regular draft must be generated and published before planning operations.

## Standard school setup workbook
Download blank or illustrative sample from Import. Fill Teachers, Classes, Subjects and Curriculum with exact headers. Separate files may contain individual standard sheets, but duplicate sheets and mixed historical/standard uploads are rejected. Without curriculum rows, directory records are updated only. For curriculum replacement include all referenced teachers, classes and subjects and complete curriculum for each uploaded class. Review the preview and explicitly confirm. Whole-school deactivation defaults off. The existing atomic RPC stores reviewed weekly counts, teacher codes, parallel groups and daily patterns. Review duty eligibility, bell times, groups and workload before generation. Samples are not a complete feasible school timetable. No new migration is needed.
