"""An optional supervised revision is never unqualified specialist teaching."""
import unittest
from optimizer.planner import solve
from optimizer.acceptance import verify_output


class WeeklyOffCoverTests(unittest.TestCase):
    def snapshot(self, allow=False, practical=False):
        return {
            "planning_mode": "operations",
            "policy": {"educational_quality": True, "allow_off_supervision": allow,
                       "fill_all_academic": False, "demanding_mode": "consecutive"},
            "calendar": [{"id":"2027-04-04","holiday_duty":True,"holiday_team_size":1},
                         {"id":"2027-04-05","teaching":True}],
            "teachers": [
                {"id":"specialist","subjects":["math"],"roles":["holiday_duty"]},
                {"id":"supervisor","subjects":["art"],"roles":["remedial"]},
            ],
            "groups":[{"id":"class","class_id":"class","band":"junior"}],
            "subjects":[{"id":"math","name":"Mathematics"},{"id":"art","name":"Art","demanding":False}],
            "activities":[
                {"id":"lesson","kind":"class","subject":"math","groups":["class"],
                 "dates":["2027-04-05"],"min_count":1,"max_count":1,"windows":[[460,500]],
                 "preferred_teacher":"specialist","grade_pool":["specialist"],"practical":practical},
                {"id":"holiday","kind":"holiday_duty","dates":["2027-04-04"],"min_count":1,"max_count":1,
                 "eligible_teachers":["specialist"],"windows":[[600,720]]},
            ],
        }

    def test_strict_infeasible(self):
        self.assertEqual(solve(self.snapshot(),seconds=5)["status"],"INFEASIBLE")

    def test_opt_in_revision(self):
        plan=self.snapshot(True)
        out=solve(plan,seconds=5)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        lesson=next(a for a in out["assignments"] if a["activity"]=="lesson")
        self.assertEqual((lesson["teacher"],lesson["subject"],lesson["mode"]),("supervisor","math","supervise"))
        self.assertEqual(out["weekly_off"][0]["teacher"],"specialist")
        verify_output(plan,out)

    def test_rotation_prefers_unused_eligible_teacher(self):
        plan=self.snapshot(True)
        plan["activities"]=plan["activities"][1:]
        plan["activities"][0]["eligible_teachers"]=["specialist","supervisor"]
        plan["teachers"][0]["duty_history"]={"holiday_duty":3,"holiday_recent":1}
        plan["teachers"][1]["roles"].append("holiday_duty")
        out=solve(plan,seconds=10)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual(out["assignments"][0]["teacher"],"supervisor")

    def test_rotation_can_repeat_when_only_eligible_teacher(self):
        plan=self.snapshot(True)
        plan["teachers"][0]["duty_history"]={"holiday_duty":3,"holiday_recent":1}
        out=solve(plan,seconds=10)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertTrue(any("repeat" in d for d in out["diagnostics"]))

    def test_practical_never_supervised(self):
        self.assertEqual(solve(self.snapshot(True,True),seconds=5)["status"],"INFEASIBLE")

    def test_revision_cannot_replace_staff_without_earned_off(self):
        plan=self.snapshot(True)
        plan["calendar"]=[{"id":"2027-04-05","teaching":True}]
        plan["activities"]=plan["activities"][:1]
        plan["teachers"][0]["unavailable_dates"]=["2027-04-05"]
        self.assertEqual(solve(plan,seconds=5)["status"],"INFEASIBLE")

    def test_mod_rotates_within_week(self):
        plan=self.snapshot()
        dates=[f"2027-04-{day:02d}" for day in range(5,11)]
        plan["calendar"]=[{"id":d,"teaching":True,"require_mod":True} for d in dates]
        plan["teachers"]=[{"id":f"t{i}","subjects":["math"],"roles":["mod"]} for i in range(6)]
        plan["activities"]=[{"id":f"mod-{d}","kind":"mod","dates":[d],
                             "min_count":1,"max_count":1} for d in dates]
        out=solve(plan,seconds=10)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        mods=[a for a in out["assignments"] if a["kind"]=="mod"]
        self.assertEqual(len(mods),6)
        self.assertEqual(len({a["teacher"] for a in mods}),6)
        # Two teachers have not served in this round at the start of next week.
        plan["teachers"].extend([{"id":"t6","subjects":["math"],"roles":["mod"]},
                                 {"id":"t7","subjects":["math"],"roles":["mod"]}])
        for t in plan["teachers"][:6]:
            t["duty_history"]={"mod":1}
        out=solve(plan,seconds=10)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        mods=sorted((a for a in out["assignments"] if a["kind"]=="mod"),key=lambda a:a["date"])
        self.assertEqual({a["teacher"] for a in mods[:2]},{"t6","t7"})
        counts={t["id"]:t.get("duty_history",{}).get("mod",0) for t in plan["teachers"]}
        for a in mods:
            self.assertEqual(counts[a["teacher"]],min(counts.values()))
            counts[a["teacher"]]+=1
        # Never repeat a served teacher merely because the remaining staff are absent.
        for t in plan["teachers"][6:]:
            t["unavailable_dates"]=dates
        self.assertEqual(solve(plan,seconds=10)["status"],"INFEASIBLE")

    def test_mod_category_order_repeats_only_after_full_round(self):
        plan=self.snapshot()
        dates=[f"2027-04-{day:02d}" for day in range(5,11)]
        plan["calendar"]=[{"id":d,"teaching":True,"require_mod":True} for d in dates]
        plan["teachers"]=[{"id":f"t{i}","subjects":["math"],"roles":["mod"],"mod_rank":i}
                          for i in range(3)]
        plan["activities"]=[{"id":f"mod-{d}","kind":"mod","dates":[d],
                             "min_count":1,"max_count":1} for d in dates]
        out=solve(plan,seconds=10)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        mods=sorted((a for a in out["assignments"] if a["kind"]=="mod"),key=lambda a:a["date"])
        self.assertEqual([a["teacher"] for a in mods],["t0","t1","t2","t0","t1","t2"])
