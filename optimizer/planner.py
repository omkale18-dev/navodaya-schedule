"""One dated planning model for academic classes, remedial, study and duties.

The solver works on atomic student groups and real clock intervals. A combined
lesson lists every group it serves; split electives use disjoint groups.
"""
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
import re
from time import monotonic

from .model import Model
from .quality import add_quality, audit_quality

NON_DEMANDING = {
    "computer", "computer science", "comp", "supw", "art", "music", "pe", "pr",
    "physical education", "health check", "healthcare", "health care", "skill it", "handicraft", "we",
    "work education", "yoga", "library", "counseling", "counselling",
}
KINDS = {"class", "remedial", "evening", "mod", "holiday_duty"}
DEFAULT_PERIODS = {
    "junior": [(460, 500), (540, 580), (580, 620), (620, 655),
               (655, 690), (700, 740), (740, 780), (780, 820)],
    "senior": [(460, 500), (500, 540), (580, 620), (620, 655),
               (655, 690), (700, 740), (740, 780), (780, 820)],
}

def demanding(name):
    return re.sub(r"[^a-z0-9]+", " ", name.lower()).strip() not in NON_DEMANDING


def require(condition, message):
    if not condition:
        raise ValueError(message)


def indexed(rows, label):
    result = {}
    for row in rows:
        key = row["id"]
        require(isinstance(key, str) and key and key not in result, f"Invalid or duplicate {label} ID: {key}")
        result[key] = row
    return result


def integer(value, label, low=0, high=100000):
    require(type(value) is int and low <= value <= high, f"Invalid {label}: {value}")
    return value


def day(value):
    parsed = date.fromisoformat(value)
    require(parsed.isoformat() == value, f"Use ISO date: {value}")
    return parsed


def interval(pair):
    require(len(pair) == 2 and all(type(x) is int for x in pair)
            and 0 <= pair[0] < pair[1] <= 1440, f"Invalid interval: {pair}")
    return tuple(pair)


@dataclass(frozen=True)
class Candidate:
    activity: str
    teacher: str
    date: str
    start: int
    end: int
    periods: tuple[tuple[int, int], ...]


def build(snapshot):
    model = Model()
    teachers = indexed(snapshot["teachers"], "teacher")
    groups = indexed(snapshot["groups"], "group")
    subjects = indexed(snapshot["subjects"], "subject")
    activities = indexed(snapshot["activities"], "activity")
    calendar = indexed(snapshot["calendar"], "calendar date")
    for d in calendar:
        day(d)
    require(calendar and teachers and groups and activities, "Calendar, teachers, groups and activities are required")
    for group in groups.values():
        require(group.get("class_id") and group.get("band") in snapshot.get("periods", DEFAULT_PERIODS),
                f"Invalid class or band for group {group['id']}")
    periods = {name: [interval(p) for p in items]
               for name, items in snapshot.get("periods", DEFAULT_PERIODS).items()}
    for band, items in periods.items():
        require(items and len(items) == len(set(items)) and items == sorted(items)
                and all(a[1] <= b[0] for a, b in zip(items, items[1:])), f"Overlapping or unordered periods: {band}")
        # Consecutive periods touch; any actual break must be at least ten minutes.
        require(all(b[0] == a[1] or b[0]-a[1]>=10 for a,b in zip(items,items[1:])),
                f"Break shorter than 10 minutes: {band}")
        require(any(b[0] - a[1] >= 10 for a, b in zip(items, items[1:])), f"Missing 10-minute recess: {band}")
    parsed_dates = {d: day(d) for d in calendar}
    week_of = {d: (value-timedelta(days=value.weekday())).isoformat() for d,value in parsed_dates.items()}
    lesson_dates = sorted(d for d, info in calendar.items() if info.get("teaching", False))
    teaching = set(lesson_dates)
    policy = snapshot.get("policy", {})
    daily_limit = integer(policy.get("max_main_daily", 6), "daily teaching maximum", 1, 6)
    consecutive = integer(policy.get("max_consecutive", 3), "consecutive teaching maximum", 1, 3)
    difficult_limit = integer(policy.get("max_demanding", 3), "demanding subject maximum", 1, 3)
    off_limit = integer(policy.get("max_weekly_off_daily", 2), "weekly off maximum", 1, 2)
    difficult_mode = policy.get("demanding_mode", "distinct")
    require(difficult_mode in {"distinct", "periods", "consecutive"}, "Invalid demanding_mode")
    require(difficult_mode != "consecutive" or policy.get("educational_quality"), "Consecutive demanding mode requires educational checks")
    require(policy.get("demanding_scope", "class") in {"class", "group"}, "Invalid demanding_scope")
    active = {tid for tid, t in teachers.items() if t.get("active", True)}
    for tid, t in teachers.items():
        require(set(t.get("subjects", [])) <= subjects.keys(), f"Unknown eligibility subject for {tid}")
        require(set(t.get("unavailable_dates", [])) <= calendar.keys(), f"Unknown unavailable date for {tid}")
        for key in ("max_main_weekly", "max_remedial_weekly", "max_evening_weekly"):
            if key in t:
                integer(t[key], f"{tid}.{key}")
    for s in subjects.values():
        require(isinstance(s.get("name"), str) and bool(s["name"].strip()), "Subject name required")

    candidates = {}
    by_activity = defaultdict(list)
    teacher_intervals = defaultdict(list)
    group_intervals = defaultdict(list)
    main_cells = defaultdict(list)
    teacher_main_periods = defaultdict(list)
    demanding_on_day = defaultdict(lambda: defaultdict(set))
    subject_day_units = defaultdict(dict)
    weekly_counts = defaultdict(list)
    duty_by_day = defaultdict(list)
    mod_by_day = defaultdict(list)
    mod_pool = set()
    teacher_duties = defaultdict(list)
    teacher_dates = defaultdict(list)
    supervised_cover = {}
    # A teacher can earn an off only if a holiday role is actually available.
    # This is a necessary condition, not a heuristic restriction.
    possible_off = set()
    if snapshot.get('planning_mode') == 'operations' and policy.get('allow_off_supervision'):
        for duty in activities.values():
            if duty['kind'] != 'holiday_duty':
                continue
            ids = duty.get('eligible_teachers', duty.get('grade_pool', list(active)))
            for tid in set(ids) & active:
                t = teachers[tid]
                if 'holiday_duty' not in t.get('roles', []) or (duty.get('gender') and duty['gender'] != t.get('gender')):
                    continue
                for d in duty.get('dates', lesson_dates):
                    if d not in calendar or not calendar[d].get('holiday_duty') or d in t.get('unavailable_dates', []):
                        continue
                    monday = parsed_dates[d] + timedelta(days=7-parsed_dates[d].weekday())
                    possible_off.update((tid, off) for off in lesson_dates if monday <= parsed_dates[off] < monday+timedelta(days=7) and off not in t.get('unavailable_dates', []))

    def add_candidate(a, tid, d, start, end, block=(), supervision=False):
        aid, kind = a["id"], a["kind"]
        c = Candidate(aid, tid, d, start, end, tuple(block))
        if c in candidates:
            return
        require(len(candidates) < 200_000, "Planning input exceeds candidate limit; reduce horizon or restrict activity windows")
        cost = 10000 if a.get("preferred_teacher") and tid != a["preferred_teacher"] else 0
        if policy.get("educational_quality") and "grade_preferred" in a and tid not in a["grade_preferred"]:
            cost += 80 if kind=="class" else 8
        if policy.get("educational_quality") and kind=="remedial" and a.get("mode")=="supervise":
            qualifications=[subjects[s] for s in teachers[tid].get("subjects",[]) if s in subjects]
            if qualifications and all(s.get("demanding",demanding(s["name"])) for s in qualifications):
                cost += 4  # prefer available non-demanding specialists for study supervision
        if snapshot.get("planning_mode") == "operations" and kind in {"holiday_duty", "mod"}:
            history = integer(teachers[tid].get("duty_history", {}).get(kind, 0), "duty history")
            # Individual marginal fairness, not just maximum load. A repeated
            # holiday team must not win merely by saving a handful of covers.
            cost += history * (200000 if kind == "holiday_duty" else 2000)
            if kind == "holiday_duty" and teachers[tid].get("duty_history", {}).get("holiday_recent", 0):
                cost += 500000
        if supervision:
            cost += 100000000 * max(1, len(block))  # minimize missed specialist teaching first
        i = model.var(f"{aid}/{tid}/{d}/{start}", cost=cost)
        if supervision:
            supervised_cover[i] = (a["preferred_teacher"], d)
        candidates[c] = i
        by_activity[aid].append(i)
        teacher_dates[tid, d].append(i)
        week = week_of[d]
        if kind in {"mod", "holiday_duty"}:
            teacher_duties[tid, d].append(i)
        if kind == "mod":
            mod_by_day[d].append(i)
        else:
            teacher_intervals[tid, d].append((start, end, i))
            for gid in a.get("groups", []):
                group_intervals[gid, d].append((start, end, i))
        units = len(block) if kind == "class" else 1
        weekly_counts[tid, week, kind].append((i, units))
        if kind == "class":
            for p in block:
                teacher_main_periods[tid, d].append((p, i))
                for gid in a["groups"]:
                    main_cells[gid, d, p].append(i)
                    sid = a.get("subject")
                    subject_day_units[gid, d, sid][i] = len(block)
                    subj = subjects.get(sid)
                    if subj and subj.get("demanding", demanding(subj["name"])):
                        scope = groups[gid]["class_id"] if policy.get("demanding_scope", "class") == "class" else gid
                        demanding_on_day[scope, d][a["subject"]].add(i)
        if kind == "holiday_duty":
            duty_by_day[d].append(i)

    for a in activities.values():
        aid, kind = a["id"], a["kind"]
        require(kind in KINDS, f"Unknown activity type: {aid}")
        gids = a.get("groups", [])
        require(len(gids) == len(set(gids)) and set(gids) <= groups.keys(), f"Unknown/duplicate groups: {aid}")
        require(kind not in {"class", "remedial", "evening"} or gids, f"Student groups required: {aid}")
        subj = a.get("subject")
        require(subj is None or subj in subjects, f"Unknown subject: {aid}")
        mode = a.get("mode", "teach" if kind == "class" else "supervise")
        require(mode in {"teach", "supervise"}, f"Unknown mode: {aid}")
        require(kind != "class" or mode == "teach" or (policy.get("educational_quality") and mode=="supervise" and subj is None), f"Class must be taught or approved supervised study: {aid}")
        require(mode != "teach" or subj in subjects, f"Teaching requires a subject: {aid}")
        if kind == "remedial" and mode == "teach":
            require(subjects[subj].get("demanding", demanding(subjects[subj]["name"])),
                    f"Non-demanding remedial activity must use supervision mode: {aid}")
        ids = a.get("eligible_teachers", a.get("grade_pool", list(active)))
        require(set(ids) <= teachers.keys(), f"Unknown eligible teacher: {aid}")
        # Supervised residential groups can require staff of a particular gender.
        # A mixed group must be configured explicitly by its administrator.
        group_genders = {groups[g].get("gender") for g in gids} - {None, "mixed"}
        supervision_gender = a.get("gender")
        if kind == "evening" and len(group_genders) == 1:
            inferred = next(iter(group_genders))
            require(supervision_gender in {None, inferred}, f"Contradictory gender requirement: {aid}")
            supervision_gender = inferred
        elif kind == "evening" and len(group_genders) > 1:
            require(supervision_gender is not None, f"Specify supervision eligibility for mixed group: {aid}")
        eligible = []
        for tid in sorted(set(ids) & active):
            t = teachers[tid]
            if mode == "teach" and subj not in t.get("subjects", []):
                continue
            if kind in {"mod", "holiday_duty", "evening", "remedial"} and kind not in t.get("roles", []):
                continue
            if supervision_gender and supervision_gender != t.get("gender"):
                continue
            eligible.append(tid)
        if kind == "mod":
            mod_pool.update(eligible)
        if a.get("preferred_teacher") is not None:
            require(snapshot.get("planning_mode") == "operations" and a["preferred_teacher"] in teachers,
                    f"Invalid routine teacher: {aid}")
        allowed_dates = sorted(set(a.get("dates", lesson_dates)))
        require(set(allowed_dates) <= calendar.keys(), f"Unknown calendar date: {aid}")
        if kind == "class":
            date_weeks = {week_of[d] for d in allowed_dates}
            require(len(date_weeks) == 1, f"Class requirement must specify dates in exactly one week: {aid}")
        length = integer(a.get("block_periods", 1), f"{aid}.block_periods", 1, 8)
        require(kind == "class" or length == 1, f"Block periods only apply to class: {aid}")
        if kind=="class" and snapshot.get("planning_mode")=="routine" and policy.get("educational_quality"):
            if "min_teaching_days" in a:
                n=integer(a["min_teaching_days"],f"{aid}.min_teaching_days",1,len(allowed_dates))
                require(n*length<=a["min_count"],f"Minimum teaching days exceed weekly periods: {aid}")
            if a.get("core_daily"):
                require(length==1 and a["min_count"]>=len(allowed_dates),f"Same daily slot requires one period every day: {aid}")
            for key in ("fixed_period","reference_period"):
                if key in a:
                    integer(a[key],f"{aid}.{key}",1,len(periods[groups[gids[0]]["band"]]))
            require("fixed_period" not in a or a.get("core_daily"),f"Fixed period requires a same-daily-slot rule: {aid}")
        if kind == "class":
            common = set(periods[groups[gids[0]]["band"]])
            for g in gids[1:]:
                common.intersection_update(periods[groups[g]["band"]])
            possible = sorted(common)
            windows = [tuple(possible[j:j+length]) for j in range(len(possible)-length+1)
                       if all(x[1] == y[0] for x, y in zip(possible[j:j+length], possible[j+1:j+length]))]
            if snapshot.get("planning_mode") == "operations":
                fixed = [interval(w) for w in a.get("windows", [])]
                require(len(fixed) == 1, f"Operational class requires one fixed time: {aid}")
                windows = [w for w in windows if (w[0][0],w[-1][1]) == fixed[0]]
                require(len(windows) == 1, f"Fixed class time does not fit bell grid: {aid}")
        elif kind == "mod":
            windows = [((0, 1440),)]
        else:
            windows = [(interval(p),) for p in a["windows"]]
        for d in allowed_dates:
            if kind in {"class", "remedial", "evening"} and d not in teaching:
                continue
            if kind == "holiday_duty" and not calendar[d].get("holiday_duty", False):
                continue
            for window in windows:
                for tid in eligible:
                    if d not in teachers[tid].get("unavailable_dates", []):
                        add_candidate(a, tid, d, window[0][0], window[-1][1],
                                      window if kind == "class" else ())
                # Optional, explicit weekly-off safety net: non-practical lessons
                # become supervised subject revision, never unqualified teaching.
                # The next constraint ties every such candidate to an earned off.
                if (snapshot.get("planning_mode") == "operations"
                        and policy.get("allow_off_supervision") is True
                        and policy.get("educational_quality")
                        and kind in {"class", "remedial"} and mode == "teach"
                        and (a.get("preferred_teacher"), d) in possible_off and not a.get("practical") and not a.get("room")):
                    for tid in sorted(active - set(eligible) - {a["preferred_teacher"]}):
                        t = teachers[tid]
                        if ("remedial" in t.get("roles", []) and d not in t.get("unavailable_dates", [])
                                and (not supervision_gender or t.get("gender") == supervision_gender)):
                            add_candidate(a, tid, d, window[0][0], window[-1][1],
                                          window if kind == "class" else (), supervision=True)
        lo = integer(a["min_count"], f"{aid}.min_count")
        hi = integer(a["max_count"], f"{aid}.max_count", lo)
        target = integer(a.get("target_count", (lo + hi + 1)//2), f"{aid}.target_count", lo, hi)
        weight = integer(a.get("priority", 3 if kind == "class" else 2), f"{aid}.priority", 1, 100)
        terms = [(i, length) for i in by_activity[aid]]
        model.add(terms, lo, hi, f"{aid}: curriculum requirement")
        # Soft deviation allows the engine to select the weekly counts within approved bounds.
        if lo == hi:
            pass  # fixed count has no target deviation
        elif target == 0:
            for i, units in terms:
                # Revised smart remedial uses recovery/targeted-support objectives
                # rather than automatically preferring every teaching option.
                if not (policy.get("educational_quality") and kind=="remedial"):
                    model.costs[i] += units * weight * 20
        else:
            over = model.var(f"{aid}/over_target", 0, hi-target, weight * 20)
            under = model.var(f"{aid}/under_target", 0, target-lo, weight * 20)
            model.add(terms + [(over, -1), (under, 1)], target, target, f"{aid}: target")

    # Exactly one approved alternative can satisfy a session requirement
    # (e.g. a remedial subject lesson or supervised self-study).
    for choice in snapshot.get("choice_sets", []):
        aids = choice["activities"]
        require(aids and len(aids) == len(set(aids)) and set(aids) <= activities.keys(),
                f"Invalid session choice {choice.get('id')}")
        count = integer(choice.get("count", 1), "choice count", 1)
        model.count([i for aid in aids for i in by_activity[aid]], count, count,
                    label=f"session choice {choice.get('id')}")

    # Geometric conflict checking, including staggered P2 and all supervision intervals.
    def no_overlap(entries, label):
        edges = sorted({t for start, end, _ in entries for t in (start, end)})
        for start, end in zip(edges, edges[1:]):
            busy = {i for a, b, i in entries if a < end and start < b}
            if len(busy) > 1:
                model.count(busy, hi=1, label=label)
    for key, entries in teacher_intervals.items():
        no_overlap(entries, f"teacher overlap {key}")
    for key, entries in group_intervals.items():
        no_overlap(entries, f"student overlap {key}")
    if policy.get("fill_all_academic", True):
        for gid, group in groups.items():
            for d in lesson_dates:
                for p in periods[group["band"]]:
                    model.count(main_cells[gid, d, p], 1, 1, f"uncovered class {gid}/{d}/{p}")
    for (tid, d), assignments in teacher_main_periods.items():
        model.count([i for _, i in assignments], hi=daily_limit, label=f"daily cap {tid}/{d}")
        # Avoid routinely filling every teacher to the daily maximum.
        strain = model.var(f"daily_strain/{tid}/{d}", 0, daily_limit, 2)
        model.add([(i, 1) for _, i in assignments] + [(strain, -1)],
                  hi=min(4, daily_limit), label=f"daily strain {tid}/{d}")
        # Four contiguous real intervals violate a three-period run. Recess/free slots reset the run.
        by_period = defaultdict(list)
        for p, i in assignments:
            by_period[p].append(i)
        occupied = {p: model.var(f"busy/{tid}/{d}/{p[0]}") for p in by_period}
        for p, indices in by_period.items():
            model.add([(i, 1) for i in indices] + [(occupied[p], -1)], 0, 0, f"busy {tid}/{d}/{p}")
        def walk(chain):
            if len(chain) == consecutive + 1:
                model.count([occupied[p] for p in chain], hi=consecutive, label=f"consecutive cap {tid}/{d}")
                return
            for p in by_period:
                if p[0] == chain[-1][1]:
                    walk(chain + [p])
        for p in by_period:
            walk([p])

    # Spread each subject through the week. Consecutive practical blocks of two
    # incur no penalty; more than two periods of one subject in a day is allowed
    # only at a soft cost when necessary to satisfy coverage and curriculum.
    for (gid, d, sid), units in subject_day_units.items():
        if policy.get("educational_quality"):
            continue  # exact subject-day caps and spread in quality.py
        overload = model.var(f"subject_daily_excess/{gid}/{d}/{sid}", 0, sum(units.values()), 3)
        model.add(list(units.items()) + [(overload, -1)], hi=2,
                  label=f"subject distribution {gid}/{d}/{sid}")

    block_size = {i: len(c.periods) for c, i in candidates.items()}
    for (scope, d), subjects_used in demanding_on_day.items():
        if difficult_mode == "distinct":
            flags = []
            for sid, indices in subjects_used.items():
                flag = model.var(f"demanding/{scope}/{d}/{sid}")
                flags.append(flag)
                for i in indices:
                    model.add([(i, 1), (flag, -1)], hi=0, label="demanding flag")
                model.add([(flag, 1)] + [(i, -1) for i in indices], hi=0, label="demanding flag")
            model.count(flags, hi=difficult_limit, label=f"demanding cap {scope}/{d}")
        elif difficult_mode == "periods":
            model.add([(i, block_size[i]) for i in set().union(*subjects_used.values())],
                      hi=difficult_limit, label=f"demanding period cap {scope}/{d}")

    weeks = sorted(set(week_of.values()))
    for week in weeks:
        for tid in active:
            t = teachers[tid]
            for kind, cap_key in (("class", "max_main_weekly"), ("remedial", "max_remedial_weekly"),
                                  ("evening", "max_evening_weekly")):
                if cap_key in t:
                    model.add(weekly_counts[tid, week, kind], hi=t[cap_key], label=f"weekly {kind} cap {tid}/{week}")

    # Duty roles are all-day designations; individual MOD can still teach.
    for d in calendar:
        model.count(mod_by_day[d], hi=1, label=f"one MOD {d}")
        if calendar[d].get("require_mod", False):
            model.count(mod_by_day[d], 1, 1, f"MOD coverage {d}")
        if calendar[d].get("holiday_duty", False):
            team_size = integer(calendar[d].get("holiday_team_size", 6), f"{d} holiday team size", 1)
            model.count(duty_by_day[d], team_size, team_size, f"holiday team {d}")
        for tid in active:
            model.count(teacher_duties[tid, d], hi=1, label=f"one residential duty {tid}/{d}")

    # MOD rotation is cumulative, not reset each Monday or month.
    # A selected teacher must have no more prior MOD duties than any member
    # of the approved active MOD pool. Include absent teachers in that pool:
    # if their turn cannot be covered later, report infeasibility, not a repeat.
    if snapshot.get("planning_mode") == "operations" and mod_pool:
        history = {tid: integer(teachers[tid].get("duty_history", {}).get("mod", 0), "MOD history")
                   for tid in mod_pool}
        rank = {tid: integer(teachers[tid].get("mod_rank", 2), "MOD category rank", 0, 2)
                for tid in mod_pool}
        by_date = defaultdict(list)
        for c, i in candidates.items():
            if activities[c.activity]["kind"] == "mod":
                by_date[c.date].append((c.teacher, i))
        prior_mod = defaultdict(list)
        for d in sorted(by_date):
            for tid, i in by_date[d]:
                for other in sorted(mod_pool - {tid}):
                    # Earlier categories win ties in the current rotation round.
                    delta = history[other] - history[tid] - int(rank[other] < rank[tid])
                    # If selected: own prior count is lower, or tied with precedence.
                    # Otherwise the big-M bound makes the row redundant.
                    m = max(0, len(prior_mod[tid]) - delta)
                    model.add([(v, 1) for v in prior_mod[tid]] +
                              [(v, -1) for v in prior_mod[other]] + [(i, m)],
                              hi=delta + m, label=f"MOD rotation {d}/{tid}/{other}")
            for tid, i in by_date[d]:
                prior_mod[tid].append(i)

    # Every holiday duty earns one compensatory day in the next Monday–Sunday week.
    off_vars = {}
    by_off_day = defaultdict(list)
    by_teacher_off = defaultdict(list)
    # A teacher can serve only one holiday role on a date. The off entitlement
    # depends on teacher + holiday date, not on which house role wins.
    duty_credits = defaultdict(list)
    for c, i in candidates.items():
        if activities[c.activity]["kind"] == "holiday_duty":
            duty_credits[c.teacher,c.date].append(i)
    for (tid, duty_date), duty_indices in duty_credits.items():
        holiday = parsed_dates[duty_date]
        monday = holiday + timedelta(days=7-holiday.weekday())
        eligible_days = [d for d in lesson_dates if monday <= parsed_dates[d] < monday+timedelta(days=7)
                         and d not in teachers[tid].get("unavailable_dates",[])]
        earned = []
        for d in eligible_days:
            v = model.var(f"off/{tid}/{duty_date}/{d}")
            off_vars[tid,duty_date,d] = v
            earned.append(v)
            by_off_day[d].append(v)
            by_teacher_off[tid,d].append(v)
        model.add([(v,1) for v in earned]+[(i,-1) for i in duty_indices],0,0,
                  f"earned off {tid}/{duty_date}")
    for d, indices in by_off_day.items():
        model.count(indices, hi=off_limit, label=f"weekly off limit {d}")
    for (tid, d), indices in by_teacher_off.items():
        model.count(indices, hi=1, label=f"one compensatory credit per teacher/day {tid}/{d}")
        for i in teacher_dates[tid, d]:
            model.add([(v, 1) for v in indices] + [(i, 1)], hi=1, label=f"off availability {tid}/{d}")
    for i, (original, d) in supervised_cover.items():
        model.add([(i, 1)] + [(v, -1) for v in by_teacher_off[original, d]], hi=0,
                  label=f"supervised revision only for earned off {original}/{d}")
    for lock in snapshot.get("locked_weekly_off", []):
        match = [v for key,v in off_vars.items()
                 if key == (lock["teacher"],lock["duty_date"],lock["date"])]
        require(match, f"Invalid locked weekly off: {lock}")
        model.count(match, 1, 1, f"locked weekly off {lock}")

    # Separately qualified substitutes are automatically selected from each activity's eligible list.
    # Critical subject pairs should not lose their specialist teachers on the same day.
    physics = [sid for sid, s in subjects.items() if s["name"].strip().lower() == "physics"]
    chemistry = [sid for sid, s in subjects.items() if s["name"].strip().lower() == "chemistry"]
    default_pairs = [[p, c] for p in physics for c in chemistry]
    for pair in policy.get("critical_subject_pairs", default_pairs):
        require(len(pair) == 2 and set(pair) <= subjects.keys(), f"Invalid critical subject pair: {pair}")
        for d in lesson_dates:
            a_teachers = {t for t in active if pair[0] in teachers[t].get("subjects", [])}
            b_teachers = {t for t in active if pair[1] in teachers[t].get("subjects", [])}
            for a in a_teachers:
                for b in b_teachers - {a}:
                    model.count(by_teacher_off[a, d] + by_teacher_off[b, d], hi=1,
                                label=f"critical subjects off together {pair}/{d}")

    # Locked events are not silently dropped on regeneration.
    for lock in snapshot.get("locked", []):
        match = [i for c, i in candidates.items()
                 if (c.activity, c.teacher, c.date, c.start) ==
                 (lock["activity"], lock["teacher"], lock["date"], lock["start"])]
        require(len(match) == 1, f"Invalid/ambiguous locked assignment: {lock}")
        model.count(match, 1, 1, f"locked assignment {lock}")

    # Balance workload by penalizing maximum load within each staff role pool;
    # optional existing duty counts are included for cross-month fairness.
    for week in weeks:
        for kind, cap in (("class", 36), ("remedial", 12), ("evening", 6), ("mod", 7), ("holiday_duty", 7)):
            pool = sorted(tid for tid in active if weekly_counts.get((tid,week,kind)))
            if not pool:
                continue
            history = {tid: integer(teachers[tid].get("duty_history", {}).get(kind, 0), "duty history")
                       if kind in {"mod", "holiday_duty"} else 0 for tid in pool}
            peak = model.var(f"peak/{week}/{kind}", 0, max(history.values()) + max(
                cap, max(sum(n for _, n in weekly_counts[tid, week, kind]) for tid in pool)), 1)
            for tid in pool:
                model.add(weekly_counts[tid, week, kind] + [(peak, -1)], hi=-history[tid],
                          label=f"balanced workload {tid}/{week}/{kind}")
    add_quality(snapshot, model, candidates, periods)
    model.supervised_cover = frozenset(supervised_cover)
    return model, candidates, off_vars


def definite_shortages(snapshot, candidates, offs):
    """Necessary capacity checks only. No rule relaxation or heuristic rejection.

    Return concise causes when infeasibility can already be proven by missing
    candidates, required coverage, or insufficient subject staffing capacity.
    Passing these checks does not prove the whole schedule is feasible.
    """
    activities = indexed(snapshot["activities"], "activity")
    teachers = indexed(snapshot["teachers"], "teacher")
    subjects = indexed(snapshot["subjects"], "subject")
    groups = indexed(snapshot["groups"], "group")
    calendar = indexed(snapshot["calendar"], "date")
    policy = snapshot.get("policy", {})
    slots = {band:[tuple(p) for p in rows] for band,rows in snapshot.get("periods",DEFAULT_PERIODS).items()}
    teaching = [d for d,info in calendar.items() if info.get("teaching")]
    weeks = {d:(day(d)-timedelta(days=day(d).weekday())).isoformat() for d in calendar}
    by_a = defaultdict(list)
    cells = set()
    subject_staff_dates = defaultdict(lambda: defaultdict(set))
    minimums = defaultdict(int)
    holiday_staff = defaultdict(set)
    eligible_credit = {(t,duty) for t,duty,_ in offs}
    issues = []
    def add(message):
        if message not in issues and len(issues)<8:
            issues.append(message)
    for c in candidates:
        by_a[c.activity].append(c)
        a = activities[c.activity]
        if a["kind"] == "class":
            for g in a["groups"]:
                cells.update((g,c.date,p) for p in c.periods)
            if a.get("subject"):
                subject_staff_dates[a["subject"],weeks[c.date]][c.teacher].add(c.date)
        if a["kind"] == "holiday_duty" and (c.teacher,c.date) in eligible_credit:
            holiday_staff[c.date].add(c.teacher)
    for a in activities.values():
        kind = a["kind"]
        label = subjects.get(a.get("subject"),{}).get("name") or a.get("label") or kind.replace("_"," ")
        possible = sum(len(c.periods) if kind=="class" else 1 for c in by_a[a["id"]])
        if a["min_count"] > possible:
            add(f"Not enough eligible, available assignments for {label} ({', '.join(a.get('dates',[])[:2])}).")
        activity_dates=a.get("dates",teaching)
        if kind=="class" and activity_dates and a.get("subject"):
            minimums[a["subject"],weeks[activity_dates[0]]] += a["min_count"]
    for (sid,w), needed in minimums.items():
        available = sum(min(teachers[tid].get("max_main_weekly", len(dates)*policy.get("max_main_daily",6)),
                            len(dates)*policy.get("max_main_daily",6))
                        for tid, dates in subject_staff_dates[sid,w].items())
        if available < needed:
            add(f"{subjects[sid]['name']}: at least {needed} teacher periods required in week {w}, but eligible capacity is at most {available}.")
    for d,info in calendar.items():
        if info.get("holiday_duty") and len(holiday_staff[d])<info.get("holiday_team_size",6):
            add(f"{d}: only {len(holiday_staff[d])} eligible holiday-duty staff can earn an available compensatory off; {info.get('holiday_team_size',6)} required.")
    for choice in snapshot.get("choice_sets",[]):
        if sum(len(by_a[aid]) for aid in choice["activities"]) < choice.get("count",1):
            a=activities[choice["activities"][0]]
            add(f"No eligible teacher/time for a required {a['kind'].replace('_',' ')} choice on {a.get('dates',teaching)[0]}.")
    if policy.get("fill_all_academic",True):
        for d in teaching:
            missing=sum((gid,d,p) not in cells for gid,g in groups.items() for p in slots[g["band"]])
            if missing:
                add(f"{d}: {missing} student-group academic slots have no eligible assignment.")
    return issues


def result(snapshot, values, model, candidates, offs, status):
    if values is None:
        diagnostics = definite_shortages(snapshot,candidates,offs) if status=="INFEASIBLE" else []
        if status=="UNKNOWN":
            message = "No verified schedule was found within the solve time. This does not prove infeasibility. Review eligibility, locks and period ranges, then retry."
        elif status=="INFEASIBLE":
            message = "No schedule can satisfy all approved rules. " + (" ".join(diagnostics[:2]) if diagnostics else "Review staffing availability, subject ranges, locks and duty/leave coverage.")
        else:
            message = "The scheduler could not verify this input. Check the plan configuration."
        return {"status": status, "assignments": [], "weekly_off": [], "diagnostics": diagnostics,
                "message": message+" Existing published timetable unchanged."}
    errors = model.check(values)
    if errors:
        raise ValueError("Invalid solution: " + "; ".join(errors[:10]))
    activities = indexed(snapshot["activities"], "activity")
    assignments = [{"activity": c.activity, "kind": activities[c.activity]["kind"],
                    "teacher": c.teacher, "date": c.date, "start": c.start, "end": c.end,
                    "groups": activities[c.activity].get("groups", []),
                    "subject": activities[c.activity].get("subject"),
                    "mode": "supervise" if i in getattr(model, "supervised_cover", ()) else activities[c.activity].get("mode", "teach" if activities[c.activity]["kind"] == "class" else "supervise"),
                    "period_count": len(c.periods)} for c, i in candidates.items() if values[i]]
    weekly_off = [{"teacher": tid, "duty_date": duty_date, "date": d}
                  for (tid,duty_date,d), i in offs.items() if values[i]]
    workload = defaultdict(lambda: defaultdict(int))
    for a in assignments:
        workload[a["teacher"]][a["kind"]] += a["period_count"] if a["kind"] == "class" else 1
    for a in weekly_off:
        workload[a["teacher"]]["weekly_off"] += 1
    output = {"status": status, "assignments": sorted(assignments, key=lambda a: (a["date"], a["start"], a["activity"])),
            "weekly_off": sorted(weekly_off, key=lambda a: (a["date"], a["teacher"])),
            "workload": {tid: dict(counts) for tid, counts in workload.items()}}
    if snapshot.get("planning_mode") == "operations":
        recent = {t["id"] for t in snapshot["teachers"] if t.get("duty_history", {}).get("holiday_recent", 0)}
        repeats = sum(a["kind"] == "holiday_duty" and a["teacher"] in recent for a in assignments)
        if repeats:
            output["diagnostics"] = [f"{repeats} holiday-duty assignment(s) repeat the previous team; review rotation and coverage."]
    quality = audit_quality(snapshot, assignments)
    if quality is not None:
        output["quality"] = quality
    return output


def solve_built(snapshot, model, candidates, seconds):
    """Academic-first search, followed by a complete verified model.

    For large regular patterns the academic hard rules can be solved without
    the many independent residential alternatives. The provisional solution
    is only a search guide: never return it as a complete schedule. A failed
    restricted search falls back to the unrestricted original integer model.
    """
    if snapshot.get("planning_mode") == "operations":
        # Keep optimizing the original objective briefly after the first verified
        # incumbent; do not spend the full budget proving a global optimum.
        activities = {a["id"]: a for a in snapshot["activities"]}
        recent = {t["id"] for t in snapshot["teachers"] if t.get("duty_history", {}).get("holiday_recent", 0)}
        fixed = {i: 0 for c, i in candidates.items() if c.teacher in recent and activities[c.activity]["kind"] == "holiday_duty"}
        # Try a non-repeating team first, but never make a feasible school
        # schedule impossible just because some staff cannot be covered.
        if fixed and seconds >= 10:
            started = monotonic()
            status, values = model.solve(min(15, seconds * .4), fixed=fixed, improvement_seconds=4)
            if values is not None:
                return "FEASIBLE", values
            seconds = max(1, seconds - (monotonic() - started))
        return model.solve(seconds, improvement_seconds=12 if snapshot.get('policy', {}).get('allow_off_supervision') else 6)
    if (snapshot.get("planning_mode")!="routine" or not snapshot.get("policy",{}).get("educational_quality")
        or seconds<20 or not any(a["kind"]!="class" for a in snapshot["activities"])):
        return model.solve(seconds)
    started=monotonic()
    deadline=started+seconds
    def remaining():
        return max(0,deadline-monotonic())
    stages=[]
    best=None
    first_feasible=None
    first_objective=None
    bound=None
    hint={}
    def checkpoint(label, solver_model, status, values, complete=False):
        nonlocal best,first_feasible,first_objective,bound
        stats=dict(solver_model.last_solve_stats)
        stages.append({"stage":label,"status":status,**stats})
        if complete:
            if stats.get("best_objective_bound") is not None:
                bound=stats["best_objective_bound"]
            if values is not None:
                errors=model.check(values)
                if errors:
                    raise RuntimeError("Invalid staged solution: "+", ".join(errors[:10]))
                objective=sum(v*c for v,c in zip(values,model.costs))
                if first_feasible is None:
                    # The solver may have continued optimizing long after its
                    # first candidate; report the callback's actual timing.
                    lag=max(0,stats.get("cp_sat_seconds",0)-(stats.get("first_feasible_seconds") or 0))
                    first_feasible=max(0,monotonic()-started-lag)
                    first_objective=stats.get("first_objective") if stats.get("first_objective") is not None else objective
                if best is None or objective<best[0] or status=="OPTIMAL":
                    best=(objective,status,values)
    academic_ids={a["id"] for a in snapshot["activities"] if a["kind"]=="class"}
    academic={**snapshot,"activities":[a for a in snapshot["activities"] if a["id"] in academic_ids],
              "choice_sets":[ch for ch in snapshot.get("choice_sets",[]) if set(ch["activities"])<=academic_ids],
              "locked":[x for x in snapshot.get("locked",[]) if x["activity"] in academic_ids],
              "locked_weekly_off":[]}
    if academic_ids:
        pilot,pilot_candidates,_=build(academic)
        pilot_budget=min(60,seconds*.38,remaining())
        if pilot_budget>=1:
            status,values=pilot.solve(pilot_budget,feasibility_only=True)
            checkpoint("academic feasibility",pilot,status,values)
            if values is not None:
                hint={candidates[c]:values[i] for c,i in pilot_candidates.items() if c in candidates}
                fixed={i:v for i,v in hint.items() if v==1}
                # Most residential intervals are outside lessons. Try completing
                # the exact academic pattern first, without ever publishing it alone.
                fixed_budget=min(25,remaining()*.4)
                if fixed_budget>=1:
                    status,values=model.solve(fixed_budget,hints=hint,fixed=fixed)
                    checkpoint("complete provisional pattern",model,status,values,True)
    # A pilot has no authority to impose extra hard restrictions. In particular,
    # failure to finish a fixed academic pattern says nothing about full feasibility.
    if best is None and remaining()>=1:
        budget=max(1,remaining()*.7)
        status,values=model.solve(budget,hints=hint,feasibility_only=True)
        checkpoint("unrestricted feasibility",model,status,values,True)
        if status=="INFEASIBLE":
            model.last_solve_stats={**model.last_solve_stats,"stages":stages}
            return status,None
    # Improve the original combined objective using the complete feasible result
    # as a warm start. If this search times out, retain the verified incumbent.
    if remaining()>=1:
        full_hint=dict(enumerate(best[2])) if best is not None else hint
        status,values=model.solve(remaining(),hints=full_hint)
        checkpoint("unrestricted optimization",model,status,values,True)
        if status=="INFEASIBLE" and best is None:
            model.last_solve_stats={**model.last_solve_stats,"stages":stages}
            return status,None
    model.last_solve_stats={
        "cp_sat_seconds":round(sum(x.get("cp_sat_seconds",0) for x in stages),3),
        "first_feasible_seconds":round(first_feasible,3) if first_feasible is not None else None,
        "first_objective":first_objective,
        "final_objective":best[0] if best is not None else None,
        "best_objective_bound":bound,
        "stages":stages,
    }
    return (best[1],best[2]) if best is not None else ("UNKNOWN",None)


def solve(snapshot, seconds=30):
    model, candidates, offs = build(snapshot)
    if definite_shortages(snapshot,candidates,offs):
        return result(snapshot,None,model,candidates,offs,"INFEASIBLE")
    status, values = solve_built(snapshot, model, candidates, seconds)
    return result(snapshot, values, model, candidates, offs, status)
