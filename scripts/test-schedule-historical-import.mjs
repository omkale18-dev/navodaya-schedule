import assert from "node:assert/strict";
import {parseHistoricalRows,historicalErrors} from "../src/lib/historical-import.ts";
import {makePlan,validatePlan} from "../src/lib/schedule-plan.ts";
const roster=[[1,"Mr. Sample A","TGT MATHS","A1"],[2,"Mrs. Sample B","TGT HIN","B1"],[3,"Mr. Sample C","TGT SUPW","C1"],[4,"Mrs. Sample D","Nurse","D1"]];
const timetable=[["CLASS-VIA"],...["MON","TUE","WED","THUS","FRI","SAT"].map(day=>[day,"MATHSA1","HIN(HP)","MATHS/HIN(A1/B1)","HC(C1)","HC(D1)","","MATHSA1","HINB1",""])];
const d=parseHistoricalRows({roster,timetable});
assert.equal(d.teachers.length,4);assert.equal(d.classes.length,1);assert.equal(d.paired,6);assert.equal(d.blank,6);
assert.deepEqual(historicalErrors(d),[]);
const unresolved=d.mappings.find(m=>m.source_code==="HP");
assert.equal(unresolved.teacher_code,null);assert.deepEqual(unresolved.candidate_teacher_codes,["B1"]);
assert(d.subjects.includes("Health Check")&&d.subjects.includes("Handicraft"));
const groups=new Map();
for(const a of d.mappings){
 const key=a.class_name+"|"+a.subject_name;
 const m=groups.get(key)??{id:key,class_id:a.class_name,subject_id:a.subject_name,teacher_id:null,periods_per_week:0,allocations:[]};
 m.periods_per_week+=a.periods_per_week;m.allocations.push({...a,source:"reviewed_excel",teacher_id:a.teacher_code,candidate_teacher_ids:a.candidate_teacher_codes});groups.set(key,m);
}
const master={teachers:d.teachers.map(t=>({...t,id:t.code,subject:t.subjects.join(";"),is_active:true,max_main_periods:36,max_remedial:5,max_evening:4})),classes:[{id:"VI-A",name:"VI-A",group_type:"Junior",display_order:1}],subjects:d.subjects.map(name=>({id:name,name})),mappings:[...groups.values()]};
const {plan}=makePlan(master,"2026-12-28");const checked=validatePlan(plan,master);
assert.equal(checked.groups.length,4);
const split=checked.activities.filter(a=>a.kind==="class"&&a.groups.length===2);
assert.equal(split.length,2);assert(split.every(a=>a.min_count===6&&a.max_count===6));
assert.equal(new Set(split.flatMap(a=>a.groups)).size,4);
assert(checked.teachers.find(t=>t.id==="B1").subjects.includes("Hindi"));
assert.equal(checked.policy.max_main_daily,6);assert.equal(checked.policy.max_consecutive,3);
assert.throws(()=>parseHistoricalRows({roster,timetable:timetable.slice(0,-1)}),/complete Monday/);
assert.throws(()=>parseHistoricalRows({roster,timetable:structuredClone(timetable).map((r,i)=>i===1?r.map((v,j)=>j===1?"UNKNOWNZZ":v):r)}),/Unknown/);
assert(historicalErrors({...d,mappings:d.mappings.map(m=>m===unresolved?{...m,candidate_teacher_codes:[]}:m)}).length);
console.log("PASS: historical workbook parsing, explicit eligible pools, split groups, validated plan, hard limits and malformed workbook rejection");

// A daily subject can change teachers and still share a slot; daily-but-flexible
// is different from six periods concentrated in fewer days.
const observed=parseHistoricalRows({roster,timetable:[
 ["CLASS-VIA"], ...["MON","TUE","WED","THUS","FRI","SAT"].map((day,i)=>[
 day,i<3?"HIN(HP)":"HIN(B1)",i%2?"HC(C1)":"HC(D1)",i%2?"MATHS(A1)":"HC(C1)",
 i%2?"HC(D1)":"MATHS(A1)",i<3?"MATHS(A1)":"","","","",""])
]});
const hindi=observed.mappings.filter(m=>m.subject_name==="Hindi");
assert(hindi.length===2&&hindi.every(m=>m.daily_pattern?.reference_period===1&&m.daily_pattern.days===6));
const maths=observed.mappings.find(m=>m.subject_name==="Mathematics");
assert.equal(maths.daily_pattern?.days,6);assert.equal(maths.daily_pattern?.reference_period,undefined);
const concentrated=parseHistoricalRows({roster,timetable:[
 ["CLASS-VIA"], ...["MON","TUE","WED","THUS","FRI","SAT"].map((day,i)=>[day,i<3?"MATHS(A1)":"HIN(B1)",i<3?"MATHS(A1)":"HIN(B1)","","","","","","",""])
]});
assert.equal(concentrated.mappings.find(m=>m.subject_name==="Mathematics").periods_per_week,6);
assert.equal(concentrated.mappings.find(m=>m.subject_name==="Mathematics").daily_pattern,undefined);
console.log("PASS: daily pattern inference ignores teacher codes and distinguishes daily, same-slot and concentrated demand");
