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

    def test_practical_never_supervised(self):
        self.assertEqual(solve(self.snapshot(True,True),seconds=5)["status"],"INFEASIBLE")

    def test_revision_cannot_replace_staff_without_earned_off(self):
        plan=self.snapshot(True)
        plan["calendar"]=[{"id":"2027-04-05","teaching":True}]
        plan["activities"]=plan["activities"][:1]
        plan["teachers"][0]["unavailable_dates"]=["2027-04-05"]
        self.assertEqual(solve(plan,seconds=5)["status"],"INFEASIBLE")
