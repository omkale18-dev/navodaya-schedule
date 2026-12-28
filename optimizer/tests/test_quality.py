import copy
import unittest
from optimizer.planner import build, result, demanding, solve_built
from optimizer.model import Model
from unittest.mock import patch
from test_planner import solve_model, activity, MON, TUE, HAS_CP_SAT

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
    def test_daily_frequency_without_fixed_slot(self):
        s=base();a=s["activities"][0]
        a.pop("core_daily");a["min_teaching_days"]=2
        s["locked"]=[{"activity":"math","teacher":"t1","date":MON,"start":460},
                     {"activity":"math","teacher":"t1","date":TUE,"start":500}]
        out=run(s);self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual({r["date"] for r in out["assignments"]},{MON,TUE})
        self.assertEqual({r["start"] for r in out["assignments"]},{460,500})
        a["core_daily"]=True
        self.assertEqual(run(s)["status"],"INFEASIBLE")

    def test_historical_reference_is_not_a_lock(self):
        s=base();a=s["activities"][0];a["reference_period"]=1
        s["locked"]=[{"activity":"math","teacher":"t1","date":MON,"start":500}]
        out=run(s);self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual({r["start"] for r in out["assignments"]},{500})
        a["fixed_period"]=1
        self.assertEqual(run(s)["status"],"INFEASIBLE")

    def test_invalid_daily_frequency_rejected(self):
        s=base();s["activities"][0]["min_teaching_days"]=3
        with self.assertRaisesRegex(ValueError,"min_teaching_days"):
            build(s)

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

    def test_daily_theory_can_share_a_day_with_double_practical(self):
        s=base();s["periods"]["junior"].append([590,630]);s["activities"]=[
            activity("theory","class",[MON,TUE],2,2,target_count=2,subject="p",groups=["g"],core_daily=True,fixed_period=3),
            activity("lab","class",[MON,TUE],2,2,target_count=2,subject="p",groups=["g"],block_periods=2,practical=True)]
        out=run(s);self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual(out["quality"]["max_same_subject_periods"],3)
        self.assertEqual(len({a["teacher"] for a in out["assignments"]}),1)
        # A normal two-period block does not qualify for the practical exception.
        del s["activities"][1]["practical"]
        self.assertEqual(run(s)["status"],"INFEASIBLE")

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


    def test_combined_class_lead_load_counted_once(self):
        s=base()
        s["groups"].append({"id":"another","class_id":"VI-B","band":"junior"})
        s["activities"][0]["groups"].append("another")
        s["activities"][0]["eligible_teachers"]=["t1"]
        s["teachers"][0]["max_main_weekly"]=2
        out=run(s)
        self.assertIn(out["status"],("FEASIBLE","OPTIMAL"))
        self.assertEqual(len(out["assignments"]),2)
        self.assertEqual(out["workload"]["t1"]["class"],2)

    def test_subjectless_core_does_not_invent_permanent_teacher(self):
        s=base()
        s["activities"]=[activity("study","class",[MON,TUE],2,2,target_count=2,
                                  mode="supervise",core_daily=True,groups=["g"])]
        s["locked"]=[{"activity":"study","teacher":"t1","date":MON,"start":460},
                     {"activity":"study","teacher":"t2","date":TUE,"start":460}]
        self.assertIn(run(s)["status"],("FEASIBLE","OPTIMAL"))

    @unittest.skipUnless(HAS_CP_SAT,"Requires production CP-SAT")
    def test_staged_search_falls_back_if_fixed_pattern_fails(self):
        s=base()
        s["activities"].append(activity("remedial","remedial",[MON],1,1,target_count=1,
                                       mode="teach",subject="m",groups=["g"],windows=[[915,960]]))
        m,c,o=build(s)
        original=Model.solve
        def simulate_restricted_failure(model,seconds=30,**kwargs):
            if kwargs.get("fixed"):
                model.last_solve_stats={}
                return "INFEASIBLE",None
            return original(model,seconds,**kwargs)
        with patch.object(Model,"solve",simulate_restricted_failure):
            status,values=solve_built(s,m,c,20)
        self.assertIn(status,("FEASIBLE","OPTIMAL"))
        self.assertEqual(m.check(values),[])
        self.assertEqual(len(result(s,values,m,c,o,status)["assignments"]),3)
        self.assertEqual(m.last_solve_stats["stages"][1]["status"],"INFEASIBLE")
        self.assertTrue(any(x["stage"]=="unrestricted feasibility" for x in m.last_solve_stats["stages"]))

    @unittest.skipUnless(HAS_CP_SAT,"Requires production CP-SAT")
    def test_staged_search_keeps_complete_incumbent_on_timeout(self):
        s=base()
        s["activities"].append(activity("remedial","remedial",[MON],1,1,target_count=1,
                                       mode="teach",subject="m",groups=["g"],windows=[[915,960]]))
        m,c,o=build(s)
        original=Model.solve
        def simulate_final_timeout(model,seconds=30,**kwargs):
            if model is m and not kwargs.get("fixed") and not kwargs.get("feasibility_only"):
                model.last_solve_stats={}
                return "UNKNOWN",None
            return original(model,seconds,**kwargs)
        with patch.object(Model,"solve",simulate_final_timeout):
            status,values=solve_built(s,m,c,20)
        self.assertEqual(status,"FEASIBLE")
        self.assertEqual(m.check(values),[])
        self.assertEqual(len(result(s,values,m,c,o,status)["assignments"]),3)
        self.assertEqual(m.last_solve_stats["stages"][-1]["status"],"UNKNOWN")
