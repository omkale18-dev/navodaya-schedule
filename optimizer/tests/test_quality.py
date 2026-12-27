import copy
import unittest
from optimizer.planner import build, result, demanding
from test_planner import solve_model, activity, MON, TUE

def run(s):
    m,c,o=build(s)
    status,values=solve_model(m)
    return result(s,values,m,c,o,status)

def base():
    dates=[MON,TUE]
    return {"planning_mode":"routine",
            "policy":{"educational_quality":True,"demanding_mode":"consecutive","fill_all_academic":False},
            "calendar":[{"id":d,"teaching":True} for d in dates],
            "periods":{"junior":[[460,500],[500,540],[550,590]]},
            "groups":[{"id":"g","class_id":"VI-A","band":"junior"}],
            "subjects":[{"id":"m","name":"Mathematics","demanding":True},{"id":"c","name":"Chemistry","demanding":True},
                        {"id":"p","name":"Physics","demanding":True}],
            "teachers":[{"id":"t1","subjects":["m","p","c"],"roles":["remedial"]},{"id":"t2","subjects":["m","p","c"],"roles":["remedial"]}],
            "activities":[activity("math","class",dates,2,2,target_count=2,subject="m",groups=["g"],
                                   core_daily=True,grade_pool=["t1","t2"],grade_preferred=["t1"])]}

class QualityTests(unittest.TestCase):
    def test_continuity_exact_core_and_grade(self):
        s=base();s["activities"][0]["fixed_period"]=2
        out=run(s);self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        rows=out["assignments"]
        self.assertEqual({r["teacher"] for r in rows},{"t1"})
        self.assertEqual({r["start"] for r in rows},{500})
        self.assertEqual({r["date"] for r in rows},{MON,TUE})
        self.assertEqual(out["quality"]["core_daily_requirements"],1)
        for locks in [
            [{"activity":"math","teacher":"t1","date":MON,"start":500},{"activity":"math","teacher":"t2","date":TUE,"start":500}],
            [{"activity":"math","teacher":"t1","date":MON,"start":500},{"activity":"math","teacher":"t1","date":TUE,"start":460}]]:
            bad=copy.deepcopy(s);bad["locked"]=locks
            self.assertEqual(run(bad)["status"],"INFEASIBLE")
        restricted=copy.deepcopy(s);restricted["activities"][0]["grade_pool"]=["t2"]
        self.assertEqual({r["teacher"] for r in run(restricted)["assignments"]},{"t2"})

    def test_rotating_practical_rooms_and_subject_spread(self):
        s=base();s["groups"].append({"id":"b","class_id":"VI-A","band":"junior"})
        s["periods"]["junior"]=[[460,500],[500,540],[550,590]]
        s["activities"]=[]
        for sid in ("p","c"):
            for g in ("g","b"):
                key="A" if (sid=="p")==(g=="g") else "B"
                s["activities"].append(activity(sid+g,"class",[MON,TUE],2,2,target_count=2,subject=sid,groups=[g],
                    block_periods=2,room=sid+"-lab",parallel_key=key,eligible_teachers=["t1" if sid=="p" else "t2"]))
        out=run(s);self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual(len(out["assignments"]),4)
        for row in out["assignments"]:
            simultaneous=[a for a in out["assignments"] if a["date"]==row["date"] and a["start"]==row["start"]]
            self.assertEqual(len(simultaneous),2)
            self.assertEqual({a["subject"] for a in simultaneous},{"p","c"})
        bad=copy.deepcopy(s)
        for a in bad["activities"]:a["room"]="shared"
        self.assertEqual(run(bad)["status"],"INFEASIBLE")

    def test_two_distinct_theory_days_and_demanding_run(self):
        s=base();s["activities"]=[activity("math","class",[MON,TUE],2,2,target_count=2,subject="m",groups=["g"],eligible_teachers=["t1"])]
        out=run(s);self.assertEqual({a["date"] for a in out["assignments"]},{MON,TUE})
        bad=copy.deepcopy(s);bad["locked"]=[{"activity":"math","teacher":"t1","date":MON,"start":t} for t in (460,500)]
        self.assertEqual(run(bad)["status"],"INFEASIBLE")
        bad=base();bad["periods"]["junior"]=[[460,500],[500,540],[540,580],[580,620],[630,670]]
        bad["activities"]=[activity("phy","class",[MON],2,2,target_count=2,subject="p",groups=["g"],block_periods=2,eligible_teachers=["t1"]),
                          activity("chem","class",[MON],2,2,target_count=2,subject="c",groups=["g"],block_periods=2,eligible_teachers=["t2"])]
        bad["locked"]=[{"activity":"phy","teacher":"t1","date":MON,"start":460},{"activity":"chem","teacher":"t2","date":MON,"start":540}]
        self.assertEqual(run(bad)["status"],"INFEASIBLE")

    def test_smart_remedial_can_supervise_and_study_is_academic(self):
        s=base()
        s["activities"].append(activity("study","class",[MON,TUE],1,1,target_count=1,mode="supervise",groups=["g"]))
        s["choice_sets"]=[]
        for d in (MON,TUE):
            ids=[d+"teach",d+"study"]
            s["activities"] += [activity(ids[0],"remedial",[d],0,1,target_count=0,mode="teach",subject="m",groups=["g"],windows=[[915,960]]),
                                activity(ids[1],"remedial",[d],0,1,target_count=0,mode="supervise",groups=["g"],windows=[[915,960]])]
            s["choice_sets"].append({"id":d,"activities":ids,"count":1})
        out=run(s)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertGreaterEqual(out["quality"]["supervised_remedial"],1)
        self.assertGreaterEqual(out["quality"]["teaching_remedial"],1)
        self.assertEqual(len([a for a in out["assignments"] if a["activity"]=="study"]),1)
        for name in ["Handicraft","Skill/IT","Yoga","Library","Counseling","WE"]:
            self.assertFalse(demanding(name))
