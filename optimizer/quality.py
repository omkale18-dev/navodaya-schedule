"""Educational-quality rules layered on the exact scheduling model.

Only revised routines choose permanent teachers and recurring period anchors.
Dated operations may use qualified temporary cover at the original intervals.
Identical atomic student routes share academic workload objectives.
"""
from collections import defaultdict, Counter
from math import ceil


def add_quality(snapshot, model, candidates, periods):
    if not snapshot.get("policy", {}).get("educational_quality"):
        return
    routine = snapshot.get("planning_mode") == "routine"
    activities = {a["id"]: a for a in snapshot["activities"]}
    groups = {g["id"]: g for g in snapshot["groups"]}
    subjects = {s["id"]: s for s in snapshot["subjects"]}
    days = sorted(d["id"] for d in snapshot["calendar"] if d.get("teaching"))
    by_activity = defaultdict(list)
    leads = defaultdict(lambda: defaultdict(set))
    teacher_day = defaultdict(list)
    room_slots = defaultdict(set)
    # Group routes share membership for ordinary class sessions, regardless of gender.
    signatures = defaultdict(list)
    for g in groups:
        key = tuple(a["id"] for a in activities.values() if a["kind"] == "class" and g in a.get("groups", []))
        signatures[(groups[g]["band"], key)].append(g)
    representatives = {g: ids[0] for ids in signatures.values() for g in ids}
    remedial = defaultdict(dict)
    subject_day = defaultdict(dict)
    double_practical=set()
    demand_slot = defaultdict(set)
    smart_options = {aid for ch in snapshot.get("choice_sets", []) if
                     any(activities[x].get("mode") == "teach" for x in ch["activities"]) and
                     any(activities[x].get("mode") == "supervise" for x in ch["activities"]) for aid in ch["activities"]}
    # Workload and eligibility preferences apply to both types of schedule.
    for c, i in candidates.items():
        a = activities[c.activity]
        by_activity[c.activity].append((c, i))
        kind, sid = a["kind"], a.get("subject")
        if kind in ("class", "remedial", "evening"):
            teacher_day[c.teacher, c.date].append((c, i, kind))
        if a.get("room"):
            for start, end in c.periods:
                room_slots[a["room"], c.date, start, end].add(i)
        if kind == "class":
            if a.get("practical") and len(c.periods)==2:
                double_practical.add(i)
            cids = {groups[g]["class_id"] for g in a["groups"]}
            for cid in cids:
                if sid:
                    leads[cid, sid][c.teacher].add(i)
            for g in {representatives[g] for g in a["groups"]}:
                subject_day[g, c.date, sid or "__study__"][i] = len(c.periods)
                if sid and subjects[sid].get("demanding", True):
                    for p in c.periods:
                        demand_slot[g, c.date, p].add(i)
        if kind == "remedial" and routine and c.activity in smart_options:
            for g in {representatives[g] for g in a["groups"]}:
                remedial[g, c.date][i] = (sid, c.teacher, a.get("mode"), c)
    # Resource collision including staggered bell times, one instance per named room.
    by_room = defaultdict(list)
    for (room, d, start, end), indices in room_slots.items():
        by_room[room,d].append((start,end,indices))
    for (room,d), slots in by_room.items():
        edges = sorted({x for start,end,_ in slots for x in (start,end)})
        for start,end in zip(edges,edges[1:]):
            model.count(set().union(*(ids for s,e,ids in slots if s<end and start<e)),hi=1,label=f"room capacity {room}/{d}")
    for (tid,d), rows in teacher_day.items():
        # Penalize time over five hours of assigned academic/residential activity
        # and simultaneous high academic load + evening duty. Not a new legal cap.
        minutes = [(i,c.end-c.start) for c,i,_ in rows]
        strain = model.var(f"total-duty-minutes/{tid}/{d}",0,1440,1)
        model.add(minutes+[(strain,-1)],hi=300,label=f"combined workload {tid}/{d}")
        evening = [i for _,i,k in rows if k=="evening"]
        academic = [(i,len(c.periods)) for c,i,k in rows if k=="class"]
        if evening and academic:
            strain = model.var(f"evening-after-full-day/{tid}/{d}",0,2,25)
            model.add(academic+[(i,2) for i in evening]+[(strain,-1)],hi=6,label=f"evening after heavy teaching {tid}/{d}")
    # Limit consecutive demanding periods on the actual student route,
    # resetting at recess or a light period. Fixed operations inherit that pattern.
    if snapshot.get("policy",{}).get("demanding_mode") == "consecutive":
        for ids in signatures.values():
            g=ids[0]
            grid=periods[groups[g]["band"]]
            limit=snapshot["policy"].get("max_demanding",3)
            # Reserve at least one light period daily whenever the reviewed
            # curriculum provides enough light periods. Six is the preference;
            # any higher demand implied by exact counts is explicitly allowed.
            weekly_demand=sum(a["min_count"] for a in activities.values() if a["kind"]=="class" and
                              g in a.get("groups",[]) and subjects.get(a.get("subject"),{}).get("demanding",False))
            daily_cap=max(len(grid)-1,ceil(weekly_demand/max(1,len(days))))
            for d in days:
                for j in range(len(grid)-limit):
                    run=grid[j:j+limit+1]
                    if not all(a[1]==b[0] for a,b in zip(run,run[1:])):
                        continue
                    counts=Counter(i for p in run for i in demand_slot[g,d,p])
                    model.add(counts.items(),hi=limit,label=f"consecutive demanding {g}/{d}")
                counts=Counter(i for p in grid for i in demand_slot[g,d,p])
                if routine:
                    model.add(counts.items(),hi=daily_cap,label=f"daily light period {g}/{d}")
                high=model.var(f"daily-demanding-excess/{g}/{d}",0,len(grid),20)
                model.add(list(counts.items())+[(high,-1)],hi=6,label=f"balanced demanding workload {g}/{d}")
    if not routine:
        return
    # Lead teacher is chosen jointly with positions, avoiding a potentially
    # infeasible greedy teacher-allocation pass. One class-subject, one lead.
    lead_flags={}
    for (cid,sid), teacher_sets in leads.items():
        flags=[]
        for tid, indices in teacher_sets.items():
            flag=model.var(f"lead/{cid}/{sid}/{tid}")
            lead_flags[cid,sid,tid]=flag
            flags.append(flag)
            for i in indices:
                model.add([(i,1),(flag,-1)],hi=0,label=f"lead teacher {cid}/{sid}")
            model.add([(flag,1)]+[(i,-1) for i in indices],hi=0,label=f"active lead {cid}/{sid}")
        model.count(flags,hi=1,label=f"one regular teacher {cid}/{sid}")
    # Explicitly link the selected lead to each exact activity's full weekly
    # duration. These redundant equations let the solver propagate teacher
    # capacity before filling hundreds of individual period decisions.
    weekly_lead_load=defaultdict(list)
    for a in activities.values():
        if a["kind"]!="class" or not a.get("subject") or a["min_count"]!=a["max_count"]:
            continue
        cids=sorted({groups[g]["class_id"] for g in a["groups"]})
        if not cids:
            continue
        cid,sid=cids[0],a["subject"]
        units_by_teacher=defaultdict(list)
        for c,i in by_activity[a["id"]]:
            units_by_teacher[c.teacher].append((i,len(c.periods)))
        for tid in leads[cid,sid]:
            flag=lead_flags[cid,sid,tid]
            model.add(units_by_teacher[tid]+[(flag,-a["min_count"])],0,0,
                      label=f"exact lead load {a['id']}/{tid}")
            weekly_lead_load[tid].append((flag,a["min_count"]))
    for t in snapshot["teachers"]:
        if t["id"] in weekly_lead_load:
            cap=min(t.get("max_main_weekly",len(days)*snapshot["policy"].get("max_main_daily",6)),
                    len(days)*snapshot["policy"].get("max_main_daily",6))
            model.add(weekly_lead_load[t["id"]],hi=cap,label=f"weekly lead capacity {t['id']}")
    # Limit repetitions across all activities of one subject, including electives
    # and theory/practical. Explicit 3-period blocks remain possible if reviewed.
    for (g,d,sid), terms in subject_day.items():
        blocks=list(terms.values())
        maximum=max(2,max(blocks,default=1))
        labs=[i for i in terms if i in double_practical]
        # A real double-period lab plus its daily theory lesson is legitimate.
        # Allow the third period only if that practical actually occurs today;
        # three ordinary theory periods are still disallowed.
        if labs and maximum==2:
            model.add(list(terms.items())+[(i,-1) for i in labs],hi=2,label=f"student daily subject cap {g}/{sid}/{d}")
            model.add(terms.items(),hi=3,label=f"student practical-day subject cap {g}/{sid}/{d}")
        else:
            model.add(terms.items(),hi=maximum,label=f"student daily subject cap {g}/{sid}/{d}")
    parallel=defaultdict(list)
    core_resources=defaultdict(list)
    for a in activities.values():
        if a["kind"]!="class":
            continue
        aid=a["id"]; entries=by_activity[aid]; allowed=sorted(a["dates"])
        if a.get("parallel_key"):
            parallel[a["parallel_key"]].append(aid)
        if a.get("core_daily"):
            # Choose a teacher and clock interval together, once for the entire
            # week. Each option directly implies the six daily assignments.
            # This is equivalent to one lead plus an independently chosen slot,
            # but exposes the recurring teacher conflicts before day-by-day search.
            starts=sorted({c.start for c,_ in entries})
            if a.get("fixed_period") is not None:
                grid=periods[groups[a["groups"][0]]["band"]]
                k=a["fixed_period"]-1
                starts=[grid[k][0]] if 0<=k<len(grid) else []
            # Keep an observed period as a small preference, never a lock.
            grid=periods[groups[a["groups"][0]]["band"]]
            ref=a.get("reference_period")
            preferred_start=grid[ref-1][0] if isinstance(ref,int) and 1<=ref<=len(grid) else None
            slot_cost=lambda start: 2 if preferred_start is not None and start!=preferred_start else 0
            # A subjectless supervised study has no permanent subject teacher;
            # retain its slot-only interpretation rather than adding continuity.
            if not a.get("subject"):
                anchors=[model.var(f"core-slot/{aid}/{start}",cost=slot_cost(start)) for start in starts]
                model.count(anchors,1,1,label=f"daily core anchor {aid}")
                for start,flag in zip(starts,anchors):
                    for d in allowed:
                        model.add([(i,1) for c,i in entries if c.date==d and c.start==start]+[(flag,-1)],lo=0,label=f"core same slot {aid}/{d}")
                continue
            options=defaultdict(dict)
            for c,i in entries:
                if c.start in starts:
                    options[c.teacher,c.start,c.end][c.date]=i
            anchors=[]
            for (tid,start,end),dated in options.items():
                if not all(d in dated for d in allowed):
                    continue
                flag=model.var(f"core-placement/{aid}/{tid}/{start}",cost=slot_cost(start))
                anchors.append(flag)
                for d in allowed:
                    model.add([(flag,1),(dated[d],-1)],hi=0,label=f"core same slot {aid}/{d}")
                    core_resources["teacher",tid,d].append((start,end,flag))
                    for g in a["groups"]:
                        core_resources["student",g,d].append((start,end,flag))
                for cid in {groups[g]["class_id"] for g in a["groups"]}:
                    lead=lead_flags.get((cid,a.get("subject"),tid))
                    if lead is not None:
                        model.add([(flag,1),(lead,-1)],hi=0,label=f"core lead {aid}")
            model.count(anchors,1,1,label=f"daily core anchor {aid}")
        # A 2-period theory requirement must not be clustered into a single day.
        # Larger subjects use at least ceil(n/2) days, and we prefer fuller spread.
        if not a.get("core_daily") and a.get("min_count",0)>0:
            block=a.get("block_periods",1)
            minimum=min(len(allowed),ceil(a["min_count"]/max(2,block)))
            if block==1 and a["min_count"]>=2:
                minimum=max(2,minimum)
            minimum=max(minimum,a.get("min_teaching_days",0))
            flags=[]
            for d in allowed:
                indices=[i for c,i in entries if c.date==d]
                flag=model.var(f"subject-day/{aid}/{d}",cost=-3)
                flags.append(flag)
                model.add([(flag,1)]+[(i,-1) for i in indices],hi=0,label="subject present day")
                for i in indices:
                    model.add([(i,1),(flag,-1)],hi=0,label="subject day")
            model.count(flags,lo=minimum,label=f"minimum teaching days {aid}")
    for key,rows in core_resources.items():
        edges=sorted({x for start,end,_ in rows for x in (start,end)})
        for start,end in zip(edges,edges[1:]):
            model.count({i for s,e,i in rows if s<end and start<e},hi=1,label=f"core overlap {key}")
    for key,aids in parallel.items():
        base=aids[0]
        for other in aids[1:]:
            times={(c.date,c.start,c.end) for aid in (base,other) for c,_ in by_activity[aid]}
            for d,start,end in times:
                model.add([(i,1) for c,i in by_activity[base] if (c.date,c.start,c.end)==(d,start,end)]+
                          [(i,-1) for c,i in by_activity[other] if (c.date,c.start,c.end)==(d,start,end)],
                          0,0,label=f"parallel practical {key}/{d}")
    # Smart remedial: no more than one teaching session per group per day;
    # rotate subject support instead of making every session a compulsory lecture.
    # Explicit administrator-selected teaching-only sessions are not smart options.
    remedial_lead_terms=defaultdict(Counter)
    for (g,d), entries in remedial.items():
        teach=[i for i,(sid,tid,mode,c) in entries.items() if mode=="teach"]
        model.count(teach,hi=1,label=f"one smart remedial lesson daily {g}/{d}")
        heavy_count=Counter(i for (gid,day,p), ids in demand_slot.items() if gid==g and day==d for i in ids)
        if teach:
            # Prefer supervised study after a demanding academic day.
            strain=model.var(f"remedial-heavy-day/{g}/{d}",0,8,12)
            model.add(list(heavy_count.items())+[(i,3) for i in teach]+[(strain,-1)],hi=7,label=f"remedial recovery {g}/{d}")
        for i,(sid,tid,mode,c) in entries.items():
            if mode!="teach":
                continue
            cid=groups[g]["class_id"]
            flag=lead_flags.get((cid,sid,tid))
            if flag is not None:
                remedial_lead_terms[flag][i]+=1
    for flag,terms in remedial_lead_terms.items():
        maximum=sum(terms.values())
        mismatch=model.var(f"remedial-lead/{flag}",0,maximum,4)
        model.add(list(terms.items())+[(flag,-maximum),(mismatch,-1)],hi=0,
                  label="remedial class teacher preference")
    for ids in signatures.values():
        g=ids[0]
        rows=[(i,sid,mode) for (gid,d),entries in remedial.items() if gid==g for i,(sid,_,mode,_) in entries.items()]
        if not rows:
            continue
        teach=[i for i,_,mode in rows if mode=="teach"]
        study=[i for i,_,mode in rows if mode=="supervise"]
        # At least one supported study slot for genuine smart mode, and aim for
        # two targeted lessons per week without making shortage infeasible.
        if study:
            model.count(study,lo=1,label=f"smart remedial supervised study {g}")
        if teach:
            model.count(teach,lo=1,label=f"smart remedial subject support {g}")
            short=model.var(f"remedial-target/{g}",0,2,25)
            model.add([(i,1) for i in teach]+[(short,1)],lo=2,label="targeted remedial support")
        for sid in {sid for _,sid,mode in rows if mode=="teach"}:
            model.count([i for i,s,m in rows if s==sid and m=="teach"],hi=2,label=f"remedial subject variety {g}/{sid}")


def audit_quality(snapshot, assignments):
    """Independent readable quality audit; model.check also verifies every integer row."""
    if not snapshot.get("policy",{}).get("educational_quality") or snapshot.get("planning_mode")!="routine":
        return None
    activities={a["id"]:a for a in snapshot["activities"]}
    groups={g["id"]:g for g in snapshot["groups"]}
    subjects={s["id"]:s for s in snapshot["subjects"]}
    by_a=defaultdict(list)
    leads=defaultdict(set)
    counts=Counter()
    demand=defaultdict(list)
    grade_exceptions=0
    teacher_day=defaultdict(list)
    for a in assignments:
        plan=activities[a["activity"]]; by_a[a["activity"]].append(a)
        teacher_day[a["teacher"],a["date"]].append(a)
        if a["kind"]!="class":
            continue
        pool=plan.get("eligible_teachers",plan.get("grade_pool"))
        if pool is not None and a["teacher"] not in pool:
            raise ValueError("Quality audit: class teacher outside approved eligibility")
        if plan.get("grade_preferred") is not None and a["teacher"] not in plan["grade_preferred"]:
            grade_exceptions+=a["period_count"]
        for cid in {groups[g]["class_id"] for g in a["groups"]}:
            if a["subject"]:
                leads[cid,a["subject"]].add(a["teacher"])
        for g in a["groups"]:
            counts[g,a["date"],a["subject"]]+=a["period_count"]
            if a["subject"] and subjects[a["subject"]].get("demanding",True):
                demand[g,a["date"]].append(a)
    core=0;daily=0
    for a in activities.values():
        if a["kind"]!="class":
            continue
        rows=by_a[a["id"]]
        total=sum(x["period_count"] for x in rows)
        if total!=a["min_count"] or total!=a["max_count"]:
            raise ValueError("Quality audit: exact approved curriculum not met")
        if a.get("core_daily") or a.get("min_teaching_days",0)==len(a["dates"]):
            daily+=1
        if len({x["date"] for x in rows})<a.get("min_teaching_days",0):
            raise ValueError("Quality audit: minimum teaching days not met")
        if a.get("core_daily"):
            core+=1
            common=None
            for d in a["dates"]:
                slots={x["start"] for x in rows if x["date"]==d}
                common=slots if common is None else common&slots
            if not common:
                raise ValueError("Quality audit: missing daily core period")
            if a.get("fixed_period") is not None:
                from .planner import DEFAULT_PERIODS
                grid=snapshot.get("periods",DEFAULT_PERIODS)[groups[a["groups"][0]]["band"]]
                k=a["fixed_period"]-1
                if not 0<=k<len(grid) or grid[k][0] not in common:
                    raise ValueError("Quality audit: wrong fixed period")
    if any(len(t)>1 for t in leads.values()):
        raise ValueError("Quality audit: multiple permanent teachers for a class-subject")
    run=maxrun=0
    max_daily_demand=max((sum(a["period_count"] for a in rows) for rows in demand.values()),default=0)
    for rows in demand.values():
        last=None; run=0
        for a in sorted(rows,key=lambda x:x["start"]):
            run=run+a["period_count"] if last==a["start"] else a["period_count"]
            last=a["end"];maxrun=max(maxrun,run)
    if snapshot["policy"].get("demanding_mode")=="consecutive" and maxrun>3:
        raise ValueError("Quality audit: demanding run exceeded")
    heavy=sum(sum(x["period_count"] for x in rows if x["kind"]=="class")>=6 and
              any(x["kind"]=="remedial" for x in rows) and any(x["kind"]=="evening" for x in rows)
              for rows in teacher_day.values())
    return {"version":1,"class_requirements":sum(a["kind"]=="class" for a in activities.values()),
            "lead_assignments":len(leads),"core_daily_requirements":core,"daily_requirements":daily,"max_same_subject_periods":max(counts.values(),default=0),
            "max_demanding_run":maxrun,"max_daily_demanding":max_daily_demand,"supervised_remedial":sum(a["kind"]=="remedial" and a["mode"]=="supervise" for a in assignments),
            "teaching_remedial":sum(a["kind"]=="remedial" and a["mode"]=="teach" for a in assignments),
            "grade_exceptions":grade_exceptions,"heavy_teacher_days":heavy,
            "notes":["Exact curriculum, permanent teachers, recurring core periods and the approved demanding-period limit verified.",
                     "Grade exceptions count approved non-default academic periods. Review practical batches and combined workload before publishing."]}
