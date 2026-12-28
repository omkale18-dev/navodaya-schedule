# Revised six-day regular timetable

Prepare a fresh regular timetable from current school records. Existing published versions are retained. To infer daily patterns from historical Excel, apply the daily-pattern import RPC migration and re-import the source workbooks. The reusable pattern is Monday–Saturday, not an annual calendar. Weekly MOD, holiday duty, compensatory offs and substitutions remain separate dated operations.

## Rules

- Every reviewed weekly curriculum count is exact, including Physics, Chemistry and Biology where configured. An unallocated academic period is proposed as supervised study, not a randomly increased subject count. Whole-class students learn together.
- One permanent teacher per class and subject, selected jointly with all times. PGT staff default to XI–XII; TGT staff to VI–X. PGT teachers can cover IX–X if needed, but VI–VIII requires explicit approval. Computer specialists, historical senior TGT assignments and other designations need not follow the same grade restriction. Review qualifications and exceptions in the teacher selector.
- The original CLASS TT supplies class-specific daily teaching frequency and recurring same-slot patterns, independent of the subject and teacher names. Observed slots are soft references, not locks; an administrator can disable same-slot recurrence, change minimum days, or explicitly fix a period. Additional approved periods remain flexible. Records without observed patterns get no hardcoded daily subjects. Ordinary subjects with two or more weekly periods are spread over multiple days, at most two periods daily, except an explicit three-period block or a scheduled double lab plus one daily theory period (three in total). Other consecutive-period and teacher limits remain unchanged.
- No teacher teaches more than six academic periods daily or three consecutively. Academic bells preserve recess. At most three consecutive demanding periods per student learning route; recess interrupts a consecutive run. Reserve at least one light period daily when the exact curriculum has sufficient light periods; prefer six or fewer demanding periods daily. This is a workload balance rule, not a clinical assessment.
- Imported PHY/CHEM paired periods are rotating practicals: both batches receive half the paired periods in each subject, at synchronized times. Named labs are treated as single-capacity resources. Check actual facilities and elective membership. Existing BIO/PE and MATHS/HIN electives remain genuine choices unless the administrator changes them.
- Smart remedial supports both subject teaching and supervised study, prefers the student's regular teacher, limits teaching to one session per day and no more than two of a particular subject per week. At least one study and one teaching session are required when both are eligible; two teaching sessions per week are preferred. Explicitly configured teaching-only sessions remain possible.
- Evening supervision retains gender requirements; compact reports show class or batch names instead of internal atomic combinations. Workload reports also show assigned minutes and peak daily minutes. Combined academic, remedial and evening load is optimized, not a new hard legal limit; MOD is a designation rather than counted clock minutes.

## Verification

Run the existing unit/app tests and the new educational-quality school acceptance job. A draft is not publishable until a revised solver returns a verified result. Feasible is not necessarily globally optimal. A timed-out solution search does not prove that a schedule is impossible. Do not relax mandatory rules to produce a timetable. Verify the actual school data and lab/teacher exceptions before publication.


## Search and timeout behavior

For a regular timetable the solver first seeks an academic pattern using exact
curriculum, lead-teacher, core-slot, room, workload and student-route constraints.
It then tries to complete the same pattern with remedial and evening sessions.
The completed result is checked against the original full integer model before
being used as a warm start for unrestricted combined-objective optimization.
If the provisional pattern cannot be completed, the unrestricted model is tried;
an academic-only or otherwise incomplete pattern is never returned as a draft.
A later optimization timeout retains the best already verified complete schedule.
The original solve budget and all approved hard rules remain in place.
