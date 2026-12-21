import copy
import importlib.util
import unittest

from optimizer.planner import build, demanding, result

HAS_CP_SAT = importlib.util.find_spec("ortools") is not None
HAS_SCIPY = importlib.util.find_spec("scipy") is not None


def solve_model(m):
    if HAS_CP_SAT:
        return m.solve(15)
    # Development-only cross-check of the identical integer model. Production
    # never imports SciPy or falls back to an alternative engine.
    if not HAS_SCIPY:
        raise unittest.SkipTest("Install OR-Tools (or SciPy for development checks)")
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import lil_matrix
    matrix = lil_matrix((len(m.rows), len(m.names)), dtype=float)
    lower, upper = [], []
    for j, (row, lo, hi, _) in enumerate(m.rows):
        for i, coefficient in row.items():
            matrix[j, i] = coefficient
        lower.append(-np.inf if lo is None else lo)
        upper.append(np.inf if hi is None else hi)
    out = milp(m.costs, integrality=np.ones(len(m.names)), bounds=Bounds(m.lower, m.upper),
               constraints=LinearConstraint(matrix.tocsr(), lower, upper),
               options={"time_limit": 15})
    if out.x is None:
        return ("INFEASIBLE" if out.status == 2 else "UNKNOWN"), None
    values = [int(round(x)) for x in out.x]
    assert not m.check(values), m.check(values)
    return "OPTIMAL" if out.status == 0 else "FEASIBLE", values


def activity(id, kind, dates, lo=1, hi=1, **kw):
    return {"id": id, "kind": kind, "dates": dates, "min_count": lo, "max_count": hi, **kw}


SUN, MON, TUE = "2026-12-20", "2026-12-21", "2026-12-22"
DAYS = [MON, TUE]


def fixture():
    subjects = [{"id": sid, "name": name} for sid, name in
                [("p", "Physics"), ("c", "Chemistry"), ("a", "Art"), ("m", "Mathematics")]]
    teachers = [
        {"id": "ph", "subjects": ["p"], "roles": ["holiday_duty", "remedial"], "gender": "male"},
        {"id": "ch", "subjects": ["c"], "roles": ["holiday_duty", "remedial"], "gender": "female"},
        {"id": "sub", "subjects": ["p", "c"], "roles": ["mod"], "gender": "male"},
        {"id": "art", "subjects": ["a"], "roles": ["evening", "remedial"], "gender": "female"},
        {"id": "math", "subjects": ["m"], "roles": ["evening", "mod"], "gender": "male"},
    ]
    groups = [{"id": "boys", "class_id": "XI", "band": "test", "gender": "male"},
              {"id": "girls", "class_id": "XI", "band": "test", "gender": "female"}]
    both = ["boys", "girls"]
    activities = [
        activity("physics", "class", DAYS, 2, 4, target_count=3, subject="p", groups=both),
        activity("chemistry", "class", DAYS, 2, 4, target_count=3, subject="c", groups=both),
        activity("art", "class", DAYS, 1, 2, subject="a", groups=both),
        activity("math", "class", DAYS, 1, 2, subject="m", groups=both),
        activity("house-p", "holiday_duty", [SUN], eligible_teachers=["ph"], windows=[[600, 720]]),
        activity("house-c", "holiday_duty", [SUN], eligible_teachers=["ch"], windows=[[600, 720]]),
        activity("mod", "mod", [MON], eligible_teachers=["math"]),
        activity("remedial", "remedial", [MON], mode="teach", subject="p", groups=both, windows=[[915, 960]], eligible_teachers=["ph"]),
        activity("evening-g", "evening", [MON], groups=["girls"], windows=[[1110, 1185]]),
        activity("evening-b", "evening", [MON], groups=["boys"], windows=[[1110, 1185]]),
    ]
    return {"teachers": teachers, "groups": groups, "subjects": subjects, "activities": activities,
            "calendar": [{"id": SUN, "holiday_duty": True, "holiday_team_size": 2},
                         {"id": MON, "teaching": True, "require_mod": True}, {"id": TUE, "teaching": True}],
            "periods": {"test": [[460, 500], [500, 540], [550, 590], [590, 630]]}}


def run(snapshot):
    m, candidates, off = build(snapshot)
    status, values = solve_model(m)
    return result(snapshot, values, m, candidates, off, status)


class SchedulerTests(unittest.TestCase):
    def test_subject_classification(self):
        self.assertTrue(demanding("Physics"))
        for name in ["Computer", "SUPW", "ART", "Music", "PR", "Physical Education", "Health-care"]:
            self.assertFalse(demanding(name))

    def test_all_five_modules_and_coverage(self):
        s = fixture()
        # Make substitution necessary rather than relying on a solver's tie-break.
        s["teachers"][0]["max_main_weekly"] = 2
        s["activities"][0]["min_count"] = 3
        out = run(s)
        self.assertIn(out["status"], ["OPTIMAL", "FEASIBLE"])
        self.assertEqual({a["kind"] for a in out["assignments"]}, {"class", "remedial", "evening", "mod", "holiday_duty"})
        self.assertEqual(sum(a["period_count"] for a in out["assignments"] if a["kind"] == "class"), 8)
        off = {x["teacher"]: x["date"] for x in out["weekly_off"]}
        self.assertEqual(off, {"ph": TUE, "ch": MON})
        for a in out["assignments"]:
            self.assertNotEqual(off.get(a["teacher"]), a["date"])
        self.assertEqual({a["activity"]: a["teacher"] for a in out["assignments"] if a["kind"] == "evening"},
                         {"evening-g": "art", "evening-b": "math"})
        # MOD teacher can also teach and supervise on the same day.
        self.assertTrue(any(a["teacher"] == "math" and a["date"] == MON and a["kind"] != "mod" for a in out["assignments"]))
        self.assertTrue(any(a["teacher"] == "sub" and a["kind"] == "class" for a in out["assignments"]))

    def test_disabled_teacher_rejected(self):
        s = fixture()
        s["teachers"][0]["active"] = False
        self.assertEqual(run(s)["status"], "INFEASIBLE")

    def test_demanding_bound(self):
        s = fixture()
        s["policy"] = {"max_demanding": 1}
        self.assertEqual(run(s)["status"], "INFEASIBLE")

    def test_lock_and_invalid_snapshot(self):
        s = fixture()
        s["locked"] = [{"activity": "math", "teacher": "math", "date": MON, "start": 460}]
        out = run(s)
        self.assertTrue(any(a["activity"] == "math" and a["date"] == MON and a["start"] == 460 for a in out["assignments"]))
        s["locked"][0]["teacher"] = "nonexistent"
        with self.assertRaises(ValueError):
            build(s)

    def test_no_future_date_no_weekly_off(self):
        s = fixture()
        s["calendar"] = [s["calendar"][0]]
        s["activities"] = [a for a in s["activities"] if a["kind"] == "holiday_duty"]
        self.assertEqual(run(s)["status"], "INFEASIBLE")

    def test_consecutive_and_daily_limits(self):
        def one_teacher(slots):
            s = fixture()
            s["calendar"] = [{"id": MON, "teaching": True}]
            s["groups"] = [s["groups"][0]]
            s["teachers"] = [s["teachers"][0]]
            s["periods"] = {"test": slots}
            s["activities"] = [activity("physics", "class", [MON], len(slots), len(slots), subject="p", groups=["boys"])]
            return s
        self.assertIn(run(one_teacher([[460, 500], [500, 540], [550, 590], [590, 630]]))["status"], {"OPTIMAL", "FEASIBLE"})
        four = [[460, 480], [480, 500], [500, 520], [520, 540], [550, 590]]
        self.assertEqual(run(one_teacher(four))["status"], "INFEASIBLE")
        seven = [[460, 480], [480, 500], [500, 520], [530, 550], [550, 570], [580, 600], [600, 620]]
        self.assertEqual(run(one_teacher(seven))["status"], "INFEASIBLE")

    def test_parallel_groups_and_combined_class(self):
        s = fixture()
        s["calendar"] = [{"id": MON, "teaching": True}]
        s["activities"] = [
            activity("p-b", "class", [MON], 2, 2, subject="p", groups=["boys"], block_periods=2),
            activity("c-g", "class", [MON], 2, 2, subject="c", groups=["girls"], block_periods=2),
            activity("art-both", "class", [MON], 2, 2, subject="a", groups=["boys", "girls"], block_periods=2),
        ]
        out = run(s)
        self.assertIn(out["status"], {"OPTIMAL", "FEASIBLE"})
        lookup = {a["activity"]: (a["start"], a["end"]) for a in out["assignments"]}
        self.assertEqual(lookup["p-b"], lookup["c-g"])
        self.assertNotEqual(lookup["p-b"], lookup["art-both"])

    def test_remedial_choice_set(self):
        s = fixture()
        rem = next(a for a in s["activities"] if a["id"] == "remedial")
        rem["min_count"] = 0
        rem["target_count"] = 0
        s["activities"].append(activity("study", "remedial", [MON], 0, 1, target_count=0,
                                       mode="supervise", groups=["boys", "girls"], windows=[[915,960]]))
        s["choice_sets"] = [{"id": "remedial-session", "activities": ["remedial", "study"], "count": 1}]
        out = run(s)
        self.assertIn(out["status"], {"OPTIMAL", "FEASIBLE"})
        self.assertEqual(sum(a["kind"] == "remedial" for a in out["assignments"]), 1)

    def test_short_recess_rejected(self):
        s=fixture()
        s["periods"]={"test":[[460,500],[505,545],[555,595],[595,635]]}
        with self.assertRaisesRegex(ValueError,"Break shorter than 10 minutes"):
            build(s)

    def test_infeasible_diagnostics(self):
        from optimizer.planner import solve
        s=fixture()
        for t in s["teachers"]:
            t["roles"]=[r for r in t["roles"] if r!="evening"]
        out=solve(s,1)
        self.assertEqual(out["status"],"INFEASIBLE")
        self.assertFalse(out["assignments"])
        self.assertTrue(any("evening" in d for d in out["diagnostics"]))

    def test_unknown_is_not_infeasible(self):
        m,c,o=build(fixture())
        out=result(fixture(),None,m,c,o,"UNKNOWN")
        self.assertEqual(out["status"],"UNKNOWN")
        self.assertFalse(out["assignments"])
        self.assertIn("does not prove infeasibility",out["message"])

    def test_validation_of_bad_result(self):
        m, candidates, offs = build(fixture())
        with self.assertRaises(ValueError):
            result(fixture(), [0] * len(m.names), m, candidates, offs, "FEASIBLE")


if __name__ == "__main__":
    unittest.main()
