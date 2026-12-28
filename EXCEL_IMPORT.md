# Website Excel import

For testing, use the disposable Supabase school project and the feature branch. Apply the migrations once (existing test projects need `supabase/migrations/20261224000000_reviewed_curriculum_import.sql` and `supabase/migrations/20261228000000_import_daily_patterns.sql`).

1. Open **Import**. Select the workbook containing **CLASS TT** and the workbook containing **SHOT CUT NAMES OF STAFF** together.
2. Review the names, weekly subject requirements, inferred daily and fixed-period patterns, qualified teacher pools for missing codes, and proposed workload limits.
3. Confirm the import. Uploaded classes' curriculum is replaced atomically; other class records and saved schedules are not deleted. The optional uploaded-roster setting deactivates other teachers, without deleting them, and requires all existing classes in the upload.
4. Go to **Generate**, confirm staff and duty eligibility, student groups and calendar, then generate and review the schedule.

The existing directory-only import remains available for staff lists without CLASS TT. The detailed import supports the historical workbook layout (eight academic positions per day, six days per class); unsupported cells or incomplete classes are rejected rather than silently dropped. Blank academic positions are not source assignments. Weekly workload caps (36 academic, 5 remedial, 4 evening) and gender/duty suggestions are provisional, not historical facts. Unknown staff codes are retained with reviewed candidate pools rather than invented identities.

The existing historical CLI is a developer-only reference until browser acceptance is complete. Normal use does not require its generated SQL or JSON, or the synthetic seed script.

The new daily patterns are stored inside the existing reviewed allocation JSON. Previous imports did not retain placements, so re-import the original workbooks once, or set the rules manually in Generate → Curriculum. Start a fresh regular draft from current records, rather than reusing a previously saved setup. Historical slots are references; the engine is free to move them.
