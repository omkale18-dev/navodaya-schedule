// Small synthetic, complete six-day model used by the TS and actual CP-SAT tests.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {makeRoutine,makeOperationalWeek,assignmentKey,replacementCandidates,substitute} from "../src/lib/recurring-schedule.ts";
import {validatePlan} from "../src/lib/schedule-plan.ts";
import {preflight} from "../src/lib/plan-editor.ts";
import {buildGrid,workloadRows} from "../src/lib/schedule-views.ts";
const subjects=["Mathematics","English","Computer","Art"].map((name,i)=>({id:"s"+i,name}));
const teachers=Array.from({length:12},(_,i)=>({id:"teacher"+i,code:"T"+i,full_name:"Sample teacher "+i,subject:subjects.map(x=>x.name).join("; "),is_active:true,max_main_periods:36,max_remedial:5,max_evening:4}));
const master={teachers,subjects,classes:[{id:"c1",name:"VI-A",group_type:"Junior",display_order:1}],mappings:subjects.map((s,i)=>({id:"m"+i,class_id:"c1",subject_id:s.id,teacher_id:teachers[i].id,periods_per_week:12}))};
const {plan}=makeRoutine(master,"2026-12-28");
for(const [i,t] of plan.teachers.entries()){t.gender=i%2?"female":"male";t.roles=["remedial","evening","mod","holiday_duty"];}
const routine=validatePlan(plan,master);
assert.equal(routine.calendar.length,6);
assert(!routine.activities.some(a=>a.kind==="mod"||a.kind==="holiday_duty"));
assert.deepEqual(preflight(routine),[]);
assert.throws(()=>validatePlan({...routine,planning_mode:undefined},master),/MOD coverage/);
const mode=process.argv[2];
if(mode==="prepare"){
 writeFileSync(process.argv[3],JSON.stringify(routine));
 console.log("PASS: six-day recurring pattern prepared without dated duties");process.exit(0);
}
if(mode==="operations"){
 const result=JSON.parse(readFileSync(process.argv[3],"utf8"));result.schedule_kind="routine";
 assert(["FEASIBLE","OPTIMAL"].includes(result.status));
 const ops=validatePlan(makeOperationalWeek(master,"routine-id",routine,result,"2027-04-05"),master);
 assert.equal(ops.activities.filter(a=>a.kind==="holiday_duty").length,6);
 assert.equal(ops.activities.filter(a=>a.kind==="mod").length,6);
 assert.deepEqual(preflight(ops),[]);
 assert.equal(ops.activities.filter(a=>a.preferred_teacher).length,result.assignments.length);
 assert(ops.activities.filter(a=>a.preferred_teacher).every(a=>a.windows.length===1&&a.dates.length===1));
 writeFileSync(process.argv[4],JSON.stringify(ops));
 console.log("PASS: fixed regular lesson times and separate weekly duties prepared");process.exit(0);
}
if(mode==="verify"){
 const source=JSON.parse(readFileSync(process.argv[3],"utf8"));source.schedule_kind="routine";
 const actual=JSON.parse(readFileSync(process.argv[4],"utf8"));actual.schedule_kind="operations";
 const ops=JSON.parse(readFileSync(process.argv[5],"utf8"));
 assert(["FEASIBLE","OPTIMAL"].includes(actual.status));
 assert.equal(actual.weekly_off.length,6);
 const fixed=ops.activities.filter(a=>a.preferred_teacher);
 assert.equal(actual.assignments.filter(a=>["class","remedial","evening"].includes(a.kind)).length,source.assignments.length);
 for(const a of fixed){
  const got=actual.assignments.filter(x=>x.activity===a.id);
  assert.equal(got.length,1);assert.equal(got[0].date,a.dates[0]);assert.deepEqual([got[0].start,got[0].end],a.windows[0]);
  assert.equal(got[0].subject,a.subject??null);assert.deepEqual(got[0].groups,a.groups);
 }
 const selected=actual.assignments.find(a=>a.kind==="class"&&replacementCandidates(ops,actual,assignmentKey(a)).length);
 assert(selected);
 const key=assignmentKey(selected);const choices=replacementCandidates(ops,actual,key);
 assert(choices.every(t=>!actual.weekly_off.some(o=>o.teacher===t.teacher&&o.date===selected.date)));
 const blocked=choices[0].teacher;
 for(const reason of ["inactive","unqualified","off","busy","weekly cap"]){
  const p=structuredClone(ops),r=structuredClone(actual),t=p.teachers.find(x=>x.id===blocked);
  if(reason==="inactive")t.active=false;
  if(reason==="unqualified")t.subjects=[];
  if(reason==="off")r.weekly_off.push({teacher:blocked,date:selected.date,duty_date:ops.calendar[0].id});
  if(reason==="busy")r.assignments.push({...selected,teacher:blocked,activity:"busy"});
  if(reason==="weekly cap")t.max_main_weekly=0;
  assert(!replacementCandidates(p,r,key).some(x=>x.teacher===blocked),reason);
 }
 const changed=substitute(ops,actual,key,choices[0].teacher);
 assert.equal(changed.assignments.length,actual.assignments.length);assert.deepEqual(changed.weekly_off,actual.weekly_off);
 const amended=changed.assignments.find(a=>a.activity===selected.activity);
 assert.equal(amended.teacher,choices[0].teacher);assert.equal(amended.replaced_teacher,selected.teacher);
 assert.equal(changed.workload[choices[0].teacher].class,(actual.workload[choices[0].teacher]?.class??0)+selected.period_count);
 assert.equal(workloadRows(changed,"horizon","horizon").reduce((n,x)=>n+x.counts.class,0),workloadRows(actual,"horizon","horizon").reduce((n,x)=>n+x.counts.class,0));
 assert.throws(()=>substitute(ops,actual,key,selected.teacher),/eligible/);
 assert.throws(()=>makeOperationalWeek(master,"routine-id",routine,source,"2027-04-05",{snapshot:ops,result:actual}),/later/);
 assert(!buildGrid(source,"class","c1").rows[0].label.includes("2026"));
 console.log("PASS: solver preserved every routine slot, allocated six offs, and replacement changed exactly one assignment with recalculated workload");
 process.exit(0);
}
console.log("PASS: recurring template validation");
