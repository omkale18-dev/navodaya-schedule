# Navodaya intelligent scheduling engine — first implementation batch

A new, side-effect-free Python CP-SAT planner. The feature branch connects it to React/Supabase without deploying to production. It can propose a complete dated schedule without writing to the database. Old teacher identities and workbook rows are not committed.

## Run

Use Python 3.11 or 3.12, preferably in a virtual environment.

```sh
python -m pip install -r optimizer/requirements.txt
python -m optimizer optimizer/example.json --seconds 30
python -m unittest discover -s optimizer/tests -v
```

The example is synthetic and deliberately small. Production uses OR-Tools; the unit tests can cross-check the same integer model with SciPy if OR-Tools is unavailable during local development. CI installs OR-Tools explicitly.

A successful result is `OPTIMAL` or `FEASIBLE`; an infeasible / unknown / invalid result is **not publishable**. The returned assignment and weekly-off rows are draft data, with computed workload. The model checks every integer bound and constraint before returning results. Infeasibility is not relaxed into an incomplete schedule.

## School rules

- 6 regular academic periods max per teacher per day; 3 consecutive actual-clock periods max. Free time/recess resets the consecutive run. Default bell grid reflects the staggered second period and 11:30–11:40 recess in the reference workbook. Custom grids must include at least one recess, and every nonzero gap between academic periods must be at least 10 minutes.
- 3 distinct demanding subjects max per class per day by default. Computer, SUPW, Art, Music, PR/PE and Healthcare are non-demanding; each subject can override classification. If the school means three demanding **periods** rather than subjects, set `demanding_mode: "periods"`. Policy can also scope to an atomic group rather than the whole class.
- Exact teacher eligibility, active status, optional weekly workload limits, no overlapping intervals for teachers or groups. Shared class sessions and parallel electives use groups with disjoint learners, not duplicate teacher assignments.
- Each regular class group has coverage for every academic slot in the input dates. There is no trim/pad or automatic library padding.
- The engine chooses the number of periods within approved per-subject minimum/maximum limits. Targets are optional; defaults are range midpoints. It penalizes target deviation, repeated subject periods in a day, teacher daily strain, and peak workload. This does not invent curriculum minima or maxima; the school must supply valid ranges, and historical requirements are reference inputs.
- Remedial teaching uses eligible teachers of demanding subjects; supervision mode can use any suitably qualified teacher, including non-demanding subject teachers. Model allows 45- and 90-minute windows. Evening study supports combined student groups and gender eligibility. An activity configured for a specific day with count 1 ensures coverage on that date.
- MOD is not treated as a conflicting full-day teaching interval. It can coexist with teaching or study supervision, but not another residential duty or weekly off on the same day.
- Holiday duty team size defaults to 6; each selected duty earns one weekly off in the following calendar week, when classes are running. One or two staff may be off on a day, never more. Weekly off excludes *all* assignments, including MOD; coverage must still be feasible. Physics and Chemistry staff are not allocated compensatory leave together by default. Other critical pairs are configurable. Provide previously accumulated duty counts to help rotate duties fairly.
- Lock previously approved assignments and weekly offs in the input. Validation rejects impossible locks, and no assignment is silently discarded.

## Input contract (JSON)

See `example.json` for an executable example. IDs must be unique strings. Times are minutes after midnight (7:40 = 460). Dates are ISO YYYY-MM-DD. Construct calendar dates including the full following week for holiday duty credits; include any previous locked holiday assignments whose credits fall in this horizon.

| Key | Fields |
| --- | --- |
| `teachers` | `id`, eligible subject IDs in `subjects`, eligible non-class `roles` (remedial, evening, mod, holiday_duty), optional `gender` (match explicit supervision gender), `active`, `unavailable_dates`, optional `max_main_weekly`, `max_remedial_weekly`, `max_evening_weekly`, `duty_history` keyed by duty kind. Missing cap means no extra weekly cap beyond daily constraints. |
| `subjects` | `id`, `name`, optional boolean `demanding`. |
| `groups` | `id`, `class_id`, `band` (junior for VI–VIII, senior for IX–XII unless custom), optional `gender`. Every student belongs to a disjoint atomic group. Whole-class or shared sessions list all relevant atomic groups. |
| `calendar` | `id` (date), `teaching`, `holiday_duty`, optional `holiday_team_size`, `require_mod`. A group MOD is represented as holiday team duties rather than an additional individual MOD. |
| `activities` | `id`, `kind` (class/remedial/evening/mod/holiday_duty), `dates`, `min_count`, `max_count`, optional `target_count` and `priority`, `groups`, `subject`, `mode` (teach/supervise), optional `eligible_teachers`, `gender`. For non-class activities other than MOD, `windows` are candidate clock intervals. For class activities `block_periods` (1 by default) is a contiguous block; counts are actual periods, not number of blocks. Each class activity must be confined to one calendar week. |
| `periods` | Optional custom map of band to ordered clock intervals. Default matches the reference bell schedule. |
| `policy` | Optional `max_main_daily` (<=6), `max_consecutive` (<=3), `max_demanding` (<=3), `max_weekly_off_daily` (<=2), `demanding_mode`, `demanding_scope`, `critical_subject_pairs` (subject ID pairs), `fill_all_academic` (true in production). |
| `locked` | Array of activity, teacher, date, start identifying already approved assignments. |
| `locked_weekly_off` | Array of teacher, duty_date, date. |

Create one mandatory non-class activity per required group/role/date (e.g. six explicit house roles for a holiday, one evening supervisor per study group/date); the solver chooses eligible staff. A date-level team size alone does not define house role eligibility. Model combined and split student groups explicitly. Group-specific gender rules are inferred for an evening group with a single known gender, or explicitly set on an activity; actual group composition must be approved by school management.

The output has no persistence side effects. Its workload counts are assignments/periods per kind over the supplied planning horizon, not a single combined hour total.

## Original integration milestones (status below)

1. Add an authenticated scheduling service and adapt the existing Supabase directory/class allocations into this snapshot. Capture subject ranges, gender/role eligibility, atomic groups, holiday house roles and overrides in reviewed data; do not infer them from historical names.
2. Add draft schedule versions and transactional publish with a separate server-side validation/review path. Keep the existing timetable intact if the new solve is infeasible or timed out; never use the existing delete-then-insert path for this engine.
3. Wire the existing generation UI, amendment/locking, and workload/report views to the draft/published results. Preserve Excel export formats and distinguish weekly and monthly reports.
4. Run a full 14-section acceptance test with approved current teacher data, all approved subject bounds and duties, and benchmark solve time. The old files contain ambiguities and use old teacher identities; this batch does not claim that the school dataset is already feasible.

The planner runs as a separate private service deliberately: this protects the deployed schedule and allows constraints to be tested before database changes.

## Existing app integration (second batch)

The feature branch includes the admin Generate page, reviewed plan template derived from the **current** Supabase teacher/class/subject mappings, an authenticated server-only solver transport, immutable dated drafts, a separate atomic publish transaction, version history, published timetable/duty reports, workload totals and Excel export. The initial timetable tables remain unchanged; staff see only the published version, not private draft inputs. The old recurring views are used only when no smart schedule has been published.

### Deployment order (not automatically performed by the PR)
1. Apply all files in `supabase/migrations/` in chronological order to a staging Supabase project first, including `20261219000000_schedule_versions.sql` and `20261222000000_atomic_school_import.sql`, then regenerate database types when deploying. The latter installs the administrator-only directory import RPC and allocation column (previously a separate setup file); applying it after existing migrations is safe and does not change school records. The CI tests use an isolated PostgreSQL instance.
2. Deploy the private Python service from the repository root: `docker build -f optimizer/Dockerfile -t navodaya-scheduler .`; run behind HTTPS with a generated, at least 32-character `SCHEDULER_TOKEN` available as a secret. `python -m optimizer.service` is the equivalent local development command. The service has no DB credentials and rejects unauthenticated requests; use a reverse proxy with connection/rate limits. Set `PORT` as needed.
3. Configure only on the application's **server**: `SCHEDULER_URL` (HTTPS endpoint, or localhost for local testing), the matching `SCHEDULER_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, and existing Supabase URL/publishable key. Never use VITE_ prefixes for secrets. The browser authenticates with the existing staff login; server functions and DB RPCs recheck administrator access.
4. In Generate, choose a Monday. Prepare the plan from current database records. The template proposes ranges around existing reference weekly counts, two gender groups per class, separated study groups, six holiday house roles on the preceding Sunday, and weekday remedial alternatives. Review them, confirm gender/duty eligibility, and edit range limits. Do not treat these proposed ranges or timing/group defaults as approved school data. Parallel electives require explicit atomic student splits in the Curriculum form. Configure the teaching calendar, remedial, evening and duty requirements in Activities. Exceptional multi-week plans can still be imported through validated technical JSON. The solver selects subject counts within ranges and chooses among the approved remedial teaching/study alternatives.
5. Generate a draft. Review the dated assignments, coverage, compensatory leave and workload. Lock assignments or weekly offs for the next regeneration or edit the setup forms before solving again; no direct unvalidated timetable edit is exposed. Publish only after review. One published dated horizon per academic year is active; the former version remains archived. Stale inputs or a concurrent publish cause regeneration to be required rather than overwriting the active schedule.

The initial dated export has been superseded by the guided report workbook described below. The existing recurring workbook export is kept for the legacy timetable. Full integration with current school's actual data, browser acceptance and production deployment remain separate checks.

## Guided admin workflow (third batch)

1. **Week:** choose Monday and prepare from current school records, or open a saved version. Reuse a previously published setup for a later, non-overlapping week only when the master revision is unchanged. Dates shift; old locks and expired leave dates are cleared. Duty history is incremented to help the engine rotate duties. Review any fixed teacher restrictions and fresh leave.
2. **Staff:** select each active teacher, confirm gender where needed, qualifications, duty eligibility, weekly capacities and dated absences.
3. **Curriculum:** review period ranges and contiguous practical blocks, split genuine non-overlapping batches, restrict teachers if required and combine compatible lessons. Splitting a group expands existing academic and residential coverage, while teachers are counted once for a combined lesson.
4. **Activities:** edit the teaching calendar and bell grid, choose smart/teaching/study remedial sessions, organize same-gender evening groups, confirm daily MOD and holiday house role eligibility, and review locks. Compensatory weekly offs are calculated with the entire schedule. A holiday-duty date requires teaching days in its following week.
5. **Review:** check coverage and input issues; confirm the inputs before solving. The review checks are necessary but do not prove feasibility. Authoritative server validation, the optimizer and database publication guards still apply. Technical JSON import is optional and server-validated.
6. **Results:** inspect assignments, weekly offs, workload and export. Lock selected results for regeneration; edits cannot cause a previously saved draft to be published by mistake. Publish only after explicit approval.

Setup edits are held in the current browser page until a verified result is saved. No automatic publishing or master-record changes occur. Changes to the school directory require a new plan; the first setup still needs approved live teacher data. The normal workflow covers a teaching week with the preceding Sunday. Unusual multi-week plans, including additional holidays whose compensatory leave falls outside this horizon, can be imported via Technical options. Real-school browser acceptance, approved allocations, school sign-off of the updated Excel layout, and deployment remain pending.

Run `node --experimental-strip-types scripts/test-schedule-editor.mjs` to check form transformations without launching the app. GitHub Actions also runs the existing planner, database and build checks.

## School timetable and Excel reports (fourth batch)

The published and verified-draft reports now open as class-wise, teacher-wise or day-wise timetable grids with a combined duty register and the detailed assignment/weekly-off list. Use **Activity details & locks** to mark results for regeneration; these report views never modify or publish data. Each export is labeled with its saved version status, dated horizon and academic year.

The dated workbook contains 11 sheets inspired by the school's reference files:

- **Class TT:** each class has a dated teaching-day grid, actual bells and breaks, subject and current teacher code, parallel batch labels, remedial and evening activity times, and signature labels.
- **Teacher TT / Day-wise TT:** exact clock columns account for staggered junior/senior periods, including all parallel and combined groups. Multi-period blocks appear across their constituent periods and are labeled with block length. Duty and compensatory off information is alongside the academic entries.
- **Remedial / Evening Study:** dated session registers include time, student groups, mode or subject and assigned staff.
- **MOD Duty / Holiday Duty / Weekly Off / Combined Duty:** print-friendly dated registers, planned house roles, teacher designations when saved, actual compensatory off per teacher, and signature space. Holiday group MOD is identified rather than fabricated as an individual MOD assignment. Class supervision for holiday roles is shown only if specified by the saved activity; the engine does not currently schedule separate morning/night study duties.
- **Workload:** horizon, Monday-based weekly and calendar-month buckets count academic periods once per teacher assignment and other modules as sessions/duties, using the actual date of each assignment or weekly off. Partial weeks/months cover **only dates in the saved schedule**, not other weeks or archived versions.
- **Assignments:** one exact record per generated assignment (including period count), independent of the repeated period cells in visual grids.

The print layouts use A3 landscape for wide timetable grids and A4 for registers, wrapping, frozen headers and page setup; physical print readability still requires school acceptance. The workbook is a generated report, not a schedule import or an exact clone of historical Excel styling. Current roster designations, class membership and bell grid are captured as limited public display metadata in newly saved results; teacher leave, locks and eligibility are not exposed. Older results remain readable using their atomic groups and actual assignment intervals without guessing missing metadata. No migration or new dependency is required. The existing recurring workbook export remains available when no smart schedule is published.

CI runs pure projection regression tests and an actual ExcelJS write/reopen test using synthetic dates crossing a month and week, staggered bells, a combined class, parallel lessons, a double practical and weekly off. These tests verify sheet content, counts and print configuration, not visual inspection in desktop Excel or live-school acceptance.

## Full-school acceptance and optimization (fifth batch)

The reproducible test uses the same TypeScript plan builder, editor and server validation contract as the app. Its roster and allocations are **synthetic**, with the school's 14 sections, six teaching days, eight academic periods, staggered junior/senior bells, 39 synthetic teachers, 30 atomic groups, a split elective and combined lesson, a two-period practical, dated leave, 94 remedial sessions, 48 evening sessions, six MOD duties, six holiday roles and six earned offs. No teacher identities from the historical school workbooks or current school database are copied.

Run from the repository root with Node.js 22 and Python 3.11 or 3.12:

```sh
python -m pip install -r optimizer/requirements.txt
node --experimental-strip-types scripts/test-schedule-school.mjs synthetic-school.json
python -m optimizer.acceptance synthetic-school.json --seconds 45 --regenerate
```

CI's `school-acceptance` job runs the real OR-Tools backend (not SciPy). It checks every returned assignment independently: teacher/subject eligibility and dated availability, exact student-group academic coverage, clock overlaps, daily/consecutive limits, distinct demanding subjects per class, weekly capacity, required sessions and roles, earned weekly off and critical-subject conflicts. It then chooses an actual returned maths lesson, marks that teacher absent, preserves 12 unrelated assignment locks and one weekly-off lock, and exercises regeneration through the authenticated HTTP service with the application's 55-second response deadline. An impossible evening staff pool must return an empty, non-publishable INFEASIBLE response with a reason.

Baseline CI on the synthetic school fixture: 31,396 integer variables, 49,659 constraint rows, 24,525 assignment candidates; feasible at the 45-second CP-SAT budget (46.6 seconds solve/model verification plus 0.4 seconds planning build). After deduplicating equivalent bounds, using native Boolean cardinality/implication constraints, removing unnecessary target-deviation variables and sharing each off entitlement by teacher/holiday date: 29,574 variables, 46,569 constraint rows, 232 instead of 702 off variables. All hard constraints and objective terms are preserved up to constants; no teacher/student constraint was relaxed.

The first optimized CI benchmark returned FEASIBLE (not proven optimal), 1,440 student-group academic slots covered, 678 teacher academic periods, 830 assignments, every session and six offs. CP-SAT found a first feasible solution at 4.44 seconds and continued improving the objective (9,877 to 2,243) through its 45-second budget. End-to-end generation still used about 48 seconds, so a shorter final response is not claimed. Timings and objective values are measured examples, not a production latency guarantee. Feasibility-only early stopping would sacrifice quality; the 45-second benchmark budget is retained.

The preflight and solver identify definite missing candidates and subject-capacity shortages before spending the full solve budget. UNKNOWN (time budget exhausted without a solution) is distinct from INFEASIBLE. Neither is publishable. Custom bell schedules reject any gap shorter than ten minutes.

For actual school acceptance, configure the current roster and approved curriculum, role eligibility, practical groups, leave and duty allocations in a staging app. Export the reviewed JSON under Technical options and run `python -m optimizer.acceptance "/path/to/approved-plan.json" --seconds 45` locally (without `--regenerate`, which modifies only the synthetic fixture). Keep real snapshots and outputs private. Review the draft in the browser, print the reports, obtain approval from school staff, and only then publish in staging. The synthetic benchmark does not establish feasibility for the current roster. No deployment or production migration is performed by this branch.


### Regular timetable solve budget

The website gives the regular (recurring Monday–Saturday) timetable a 180-second CP-SAT budget and a 210-second HTTP response deadline, including model construction and verification. The dated operations and legacy weekly solve retain 45-second and 55-second limits respectively. The private service accepts the longer budget only for regular timetable requests. All hard constraints, quality objectives, checks, and the separate draft/publish workflow are unchanged. A timed-out search remains inconclusive; a feasible result is not necessarily optimal.

For production hosting, verify that the browser-to-app and app-to-scheduler ingress/proxy request deadlines support at least 210 seconds for regular generation. Local development requires restarting both services after this change; no database migration or dependency change is needed.
