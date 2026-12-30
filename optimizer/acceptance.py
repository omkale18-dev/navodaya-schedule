"""Full-school acceptance harness. Uses real CP-SAT only; no roster is bundled.

The checks below independently audit returned timetable rows (not just the
solver's own constraint matrix). Run against a reviewed synthetic or local
approved snapshot; never commit a real staff roster or generated schedule.
"""
from collections import Counter, defaultdict
from copy import deepcopy
import argparse
from datetime import date, timedelta
import json
from pathlib import Path
import time
from http.server import ThreadingHTTPServer
from threading import Thread
from urllib.request import Request, urlopen

from .planner import DEFAULT_PERIODS, build, demanding, result, solve, solve_built


def week(d):
    d = date.fromisoformat(d)
    return d - timedelta(days=d.weekday())


def verify_output(snapshot, out):
    assert out["status"] in {"OPTIMAL", "FEASIBLE"}, out.get("message", out["status"])
    teachers = {t["id"]: t for t in snapshot["teachers"]}
    groups = {g["id"]: g for g in snapshot["groups"]}
    subjects = {s["id"]: s for s in snapshot["subjects"]}
    activities = {a["id"]: a for a in snapshot["activities"]}
    calendar = {d["id"]: d for d in snapshot["calendar"]}
    teaching = {d for d, info in calendar.items() if info.get("teaching")}
    periods = {k: [tuple(p) for p in v] for k, v in snapshot.get("periods", DEFAULT_PERIODS).items()}
    policy = snapshot.get("policy", {})
    for slots in periods.values():
        gaps=[b[0]-a[1] for a,b in zip(slots,slots[1:])]
        assert all(gap==0 or gap>=10 for gap in gaps) and any(gap>=10 for gap in gaps)
    coverage = Counter()
    academic = defaultdict(list)
    teacher_busy = defaultdict(list)
    group_busy = defaultdict(list)
    difficult = defaultdict(set)
    difficult_counts = Counter()
    activity_counts, sessions, weekly_counts, duties, mods, holidays = (Counter() for _ in range(6))
    workloads = defaultdict(Counter)
    used = set()
    assignments_on_day = set()
    actual_offs={(o["teacher"],o["date"]) for o in out["weekly_off"]}
    for row in out["assignments"]:
        aid, tid, d, start, end = (row[k] for k in ("activity","teacher","date","start","end"))
        a, t = activities[aid], teachers[tid]
        kind = a["kind"]
        assert row["kind"] == kind and row["subject"] == a.get("subject")
        assert row["groups"] == a.get("groups", [])
        intended_mode=a.get("mode", "teach" if kind == "class" else "supervise")
        revision=(row["mode"]=="supervise" and intended_mode=="teach")
        if revision:
            assert snapshot.get("planning_mode")=="operations" and policy.get("allow_off_supervision") is True
            assert policy.get("educational_quality") and kind in {"class","remedial"}
            assert not a.get("practical") and not a.get("room") and "remedial" in t.get("roles",[])
            assert (a.get("preferred_teacher"),d) in actual_offs and tid!=a.get("preferred_teacher")
        else:
            assert row["mode"] == intended_mode
        assert t.get("active", True) and d not in t.get("unavailable_dates", [])
        if not revision:
            assert tid in a.get("eligible_teachers", a.get("grade_pool", teachers))
        assert d in a.get("dates", teaching) and d in calendar
        assert 0 <= start < end <= 1440
        assert kind == "class" or kind in t.get("roles", [])
        assert row["mode"] != "teach" or row["subject"] in t.get("subjects", [])
        assert not a.get("gender") or a["gender"] == t.get("gender")
        key = (aid, tid, d, start)
        assert key not in used, "Duplicate assignment"
        used.add(key)
        assignments_on_day.add((tid,d))
        if kind != "mod":
            teacher_busy[tid,d].append((start,end))
            for gid in row["groups"]:
                group_busy[gid,d].append((start,end))
        if kind in {"class","remedial","evening"}:
            assert d in teaching
        if kind == "class":
            selected = None
            for gid in row["groups"]:
                slots = [p for p in periods[groups[gid]["band"]] if start <= p[0] and p[1] <= end]
                assert slots and slots[0][0] == start and slots[-1][1] == end
                assert all(a[1] == b[0] for a,b in zip(slots,slots[1:])), "Block crosses break"
                assert len(slots) == row["period_count"] == a.get("block_periods",1)
                assert selected is None or slots == selected, "Incorrect combined bell grid"
                selected = slots
                for p in slots:
                    coverage[gid,d,p] += 1
                if row["subject"] and subjects[row["subject"]].get("demanding", demanding(subjects[row["subject"]]["name"])):
                    scope = groups[gid]["class_id"] if policy.get("demanding_scope","class") == "class" else gid
                    difficult[scope,d].add(row["subject"])
                    # Count a combined assignment once within each class scope.
            academic[tid,d].extend(selected)
            units = row["period_count"]
            if row["subject"] and subjects[row["subject"]].get("demanding", demanding(subjects[row["subject"]]["name"])):
                for scope in {groups[g]["class_id"] if policy.get("demanding_scope","class") == "class" else g for g in row["groups"]}:
                    difficult_counts[scope,d]+=units
        else:
            assert row["period_count"] == 0
            units = 1
            if kind != "mod":
                assert [start,end] in a["windows"], "Invalid session time"
            if kind == "mod":
                assert (start,end) == (0,1440)
                mods[d] += 1
            if kind == "holiday_duty":
                assert calendar[d].get("holiday_duty")
                holidays[d] += 1
            if kind in {"mod","holiday_duty"}:
                duties[tid,d] += 1
            if kind == "remedial" and row["mode"] == "teach":
                assert subjects[row["subject"]].get("demanding", demanding(subjects[row["subject"]]["name"]))
            if kind == "evening":
                genders = {groups[g].get("gender") for g in row["groups"]} - {None,"mixed"}
                if len(genders)==1:
                    assert t.get("gender") in genders
        sessions[aid] += 1
        activity_counts[aid] += units
        weekly_counts[tid,week(d),kind] += units
        workloads[tid][kind] += units

    for busy in (teacher_busy,group_busy):
        for key, slots in busy.items():
            slots = sorted(slots)
            assert all(a[1] <= b[0] for a,b in zip(slots,slots[1:])), f"Overlap: {key}"
    if policy.get("fill_all_academic",True):
        for gid,g in groups.items():
            for d in teaching:
                for p in periods[g["band"]]:
                    assert coverage[gid,d,p] == 1, f"Missing or duplicate class period: {gid}/{d}/{p}"
    assert all(count == 1 for count in coverage.values())
    max_run = 0
    for key, slots in academic.items():
        assert len(slots) <= policy.get("max_main_daily",6), key
        end, run = None, 0
        for start,finish in sorted(slots):
            run = run+1 if start == end else 1
            max_run = max(max_run,run)
            assert run <= policy.get("max_consecutive",3), key
            end = finish
    max_difficult = max(map(len,difficult.values()),default=0)
    if policy.get("demanding_mode","distinct") == "distinct":
        assert max_difficult <= policy.get("max_demanding",3)
    elif policy.get("demanding_mode") == "periods":
        assert max(difficult_counts.values(),default=0) <= policy.get("max_demanding",3)
    elif policy.get("demanding_mode") == "consecutive":
        from .quality import audit_quality
        if snapshot.get("planning_mode")=="routine":
            assert audit_quality(snapshot,out["assignments"]) == out.get("quality")
        demanding_slots=defaultdict(set)
        for row in out["assignments"]:
            if row["kind"]=="class" and row.get("subject") and subjects[row["subject"]].get("demanding",demanding(subjects[row["subject"]]["name"])):
                for gid in row["groups"]:
                    demanding_slots[gid,row["date"]].update(p for p in periods[groups[gid]["band"]] if row["start"]<=p[0] and p[1]<=row["end"])
        for slots in demanding_slots.values():
            run,last=0,None
            for start,end in sorted(slots):
                run=run+1 if start==last else 1
                assert run<=policy.get("max_demanding",3)
                last=end
    for a in activities.values():
        assert a["min_count"] <= activity_counts[a["id"]] <= a["max_count"], a["id"]
    for choice in snapshot.get("choice_sets",[]):
        assert sum(sessions[aid] for aid in choice["activities"]) == choice.get("count",1), choice["id"]
    for (tid,w,kind),count in weekly_counts.items():
        cap = {"class":"max_main_weekly","remedial":"max_remedial_weekly","evening":"max_evening_weekly"}.get(kind)
        if cap and cap in teachers[tid]:
            assert count <= teachers[tid][cap], (tid,w,kind)
    assert max(duties.values(),default=0) <= 1
    for d,info in calendar.items():
        assert mods[d] <= 1
        if info.get("require_mod"):
            assert mods[d] == 1
        if info.get("holiday_duty"):
            assert holidays[d] == info.get("holiday_team_size",6)
    duty_credits = Counter((r["teacher"],r["date"]) for r in out["assignments"] if r["kind"]=="holiday_duty")
    off_credits = Counter()
    by_day, off_teachers = Counter(), defaultdict(set)
    for row in out["weekly_off"]:
        t, d, duty = row["teacher"],row["date"],row["duty_date"]
        assert d in teaching and week(d) == week(duty)+timedelta(days=7)
        assert (t,d) not in assignments_on_day and d not in teachers[t].get("unavailable_dates",[])
        assert t not in off_teachers[d]
        off_teachers[d].add(t)
        by_day[d]+=1
        off_credits[t,duty]+=1
        workloads[t]["weekly_off"]+=1
    assert duty_credits == off_credits, "Holiday duty credit is missing or duplicated"
    assert max(by_day.values(),default=0) <= policy.get("max_weekly_off_daily",2)
    physics = [s for s,x in subjects.items() if x["name"].strip().lower()=="physics"]
    chemistry = [s for s,x in subjects.items() if x["name"].strip().lower()=="chemistry"]
    for left,right in policy.get("critical_subject_pairs",[[p,c] for p in physics for c in chemistry]):
        for tids in off_teachers.values():
            assert not any(a!=b and left in teachers[a].get("subjects",[]) and right in teachers[b].get("subjects",[]) for a in tids for b in tids)
    for lock in snapshot.get("locked",[]):
        assert tuple(lock[k] for k in ("activity","teacher","date","start")) in used
    for lock in snapshot.get("locked_weekly_off",[]):
        assert lock in out["weekly_off"]
    assert {t:dict(c) for t,c in workloads.items()} == out["workload"]
    return {
        "sections":len({g["class_id"] for g in groups.values()}), "atomic_groups":len(groups), "teachers":len(teachers),
        "teaching_days":len(teaching), "assignments":len(out["assignments"]), "covered_group_periods":sum(coverage.values()),
        "class_teacher_periods":sum(len(p) for p in academic.values()),
        "remedial":sum(sessions[a["id"]] for a in activities.values() if a["kind"]=="remedial"),
        "evening":sum(sessions[a["id"]] for a in activities.values() if a["kind"]=="evening"),
        "mod":sum(mods.values()), "holiday_duty":sum(holidays.values()), "weekly_off":len(out["weekly_off"]),
        "max_daily_class_periods":max(map(len,academic.values()),default=0), "max_consecutive":max_run,
        "max_demanding_subjects":max_difficult, "max_offs_per_day":max(by_day.values(),default=0),
        **({"max_consecutive_demanding_periods":out["quality"]["max_demanding_run"],
            "max_daily_demanding_periods":out["quality"]["max_daily_demanding"]}
           if out.get("quality") else {}),
    }


def benchmark(snapshot, seconds, name):
    start = time.monotonic()
    model, candidates, offs = build(snapshot)
    after_build = time.monotonic()
    status, values = solve_built(snapshot, model, candidates, seconds)
    out = result(snapshot, values, model, candidates, offs, status)
    measurements = {"case":name,"status":status, "build_seconds":round(after_build-start,3),
                    "solve_and_verify_seconds":round(time.monotonic()-after_build,3),
                    "candidates":len(candidates), "variables":len(model.names),"constraints":len(model.rows),
                    **model.last_solve_stats}
    print("BENCHMARK", json.dumps(measurements),flush=True)
    if status not in {"OPTIMAL","FEASIBLE"}:
        raise AssertionError(f"{name}: no verified schedule in {seconds} seconds: {status}")
    audit = verify_output(snapshot,out)
    print("AUDIT",json.dumps(audit),flush=True)
    return out


def benchmark_http(snapshot,seconds,name):
    # The same production HTTP adapter and 55-second client deadline used
    # by the app's private scheduler transport, with an ephemeral test secret.
    from .service import handler_for
    token="synthetic-benchmark-token-no-school-secrets"
    service=ThreadingHTTPServer(("127.0.0.1",0),handler_for(token))
    worker=Thread(target=service.serve_forever,daemon=True)
    worker.start()
    try:
        req=Request(f"http://127.0.0.1:{service.server_port}/solve",
                    data=json.dumps({"snapshot":snapshot,"seconds":seconds}).encode(),
                    headers={"Content-Type":"application/json","Authorization":"Bearer "+token})
        start=time.monotonic()
        with urlopen(req,timeout=55) as response:
            out=json.load(response)
        elapsed=time.monotonic()-start
        print("HTTP BENCHMARK",json.dumps({"case":name,"status":out["status"],"response_seconds":round(elapsed,3)}),flush=True)
        assert elapsed<55,"Exceeded application response deadline"
        print("AUDIT",json.dumps(verify_output(snapshot,out)),flush=True)
        return out
    finally:
        service.shutdown()
        service.server_close()
        worker.join(timeout=2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--seconds",type=int,default=45)
    parser.add_argument("--output",type=Path,help="Optional local result file (do not commit real data)")
    parser.add_argument("--regenerate",action="store_true",help="Also test a new absence with existing locks and an impossible staffing case (synthetic fixture only)")
    args=parser.parse_args()
    if not 1<=args.seconds<=(45 if args.regenerate else 180):
        parser.error("Use the production solve budget (1–180 seconds; regeneration max 45)")
    snapshot=json.loads(args.snapshot.read_text())
    out=benchmark(snapshot,args.seconds,"full-school")
    if args.output:
        args.output.write_text(json.dumps(out))
    if args.regenerate:
        # Choose a teacher who actually taught an allocated maths lesson and
        # ensure this test requires reassignment. Preserve unrelated locks.
        changed = deepcopy(snapshot)
        staff = {t["id"]:t for t in changed["teachers"]}
        maths = {s["id"] for s in snapshot["subjects"] if s["name"]=="Maths"}
        previous = next(a for a in out["assignments"] if a["kind"]=="class" and a["subject"] in maths)
        absent, absent_day = previous["teacher"],previous["date"]
        assert any(t["id"]!=absent and previous["subject"] in t["subjects"] for t in staff.values())
        staff[absent].setdefault("unavailable_dates",[]).append(absent_day)
        changed["locked"]=[{k:a[k] for k in ("activity","teacher","date","start")} for a in out["assignments"]
                           if a["kind"]=="class" and a["teacher"]!=absent][:12]
        changed["locked_weekly_off"]=[o for o in out["weekly_off"] if o["teacher"]!=absent][:1]
        amended=benchmark_http(changed,args.seconds,"absence-and-locks")
        assert not any(a["teacher"]==absent and a["date"]==absent_day for a in amended["assignments"])
        print("PASS: reassignment after absence; 12 assignment locks and 1 credit retained",flush=True)
        # Deliberately remove the entire evening supervision pool. No draft
        # should be returned even if every academic lesson could be allocated.
        impossible=deepcopy(snapshot)
        for t in impossible["teachers"]:
            t["roles"]=[k for k in t["roles"] if k!="evening"]
        failure=solve(impossible,1)
        assert failure["status"]=="INFEASIBLE" and not failure["assignments"] and not failure["weekly_off"]
        assert any("evening" in text for text in failure["diagnostics"])
        print("PASS: impossible staffing rejected with actionable diagnostics",flush=True)
    print("PASS: independent full-school schedule audit",flush=True)

if __name__=="__main__":
    main()
