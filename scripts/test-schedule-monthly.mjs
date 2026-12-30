import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {buildOperationsMonth, monthWeeks, recount} from "../src/lib/monthly-operations.ts";
import {makeRoutine} from "../src/lib/recurring-schedule.ts";
import {validatePlan,isModEligible} from "../src/lib/schedule-plan.ts";
import {buildGrid,sessionGrid,workloadRows,reportingWeeks} from "../src/lib/schedule-views.ts";
const subjects=["Mathematics","English","Computer","Art"].map((name,i)=>({id:"s"+i,name}));
const teachers=Array.from({length:12},(_,i)=>({id:"teacher"+i,code:"T"+i,full_name:"Sample teacher "+i,subject:subjects.map(x=>x.name).join("; "),is_active:true,max_main_periods:36,max_remedial:5,max_evening:4}));
const master={teachers,subjects,classes:[{id:"c1",name:"VI-A",group_type:"Junior",display_order:1}],mappings:subjects.map((s,i)=>({id:"m"+i,class_id:"c1",subject_id:s.id,teacher_id:teachers[i].id,periods_per_week:12}))};
const {plan}=makeRoutine(master,"2026-12-28");
for(const [i,t] of plan.teachers.entries()){t.gender=i%2?"female":"male";t.roles=["remedial","evening","mod","holiday_duty"];}
// Even an older saved routine with MOD selected must exclude leadership.
const baseTeacher=teachers[0];
for(const designation of ["PRINCIPAL","Vice Principal","Vice-Principal","VP"]){
 assert.equal(isModEligible({...baseTeacher,designation}),false);
}
assert.equal(isModEligible({...baseTeacher,category:"Admin"}),false);
assert.equal(isModEligible({...baseTeacher,code:"VP"}),false);
assert.equal(isModEligible({...baseTeacher,is_active:false}),false);
for(const category of ["PGT","TGT","Special"])assert.equal(isModEligible({...baseTeacher,category}),true);
const leadershipMaster={...master,teachers:teachers.map((t,i)=>i===0?{...t,designation:"Principal",category:"Admin"}:i===1?{...t,designation:"Vice Principal",category:"Admin"}:t)};
const leadershipPlan=validatePlan(plan,leadershipMaster);
assert.equal(leadershipPlan.teachers[0].roles.includes("mod"),false);
assert.equal(leadershipPlan.teachers[1].roles.includes("mod"),false);
assert.equal(leadershipPlan.teachers[2].roles.includes("mod"),true);
const routine=validatePlan(plan,master);
const actual=process.argv[2]?JSON.parse(readFileSync(process.argv[2],"utf8")):null;
// Local deterministic fixture tests orchestration only, NOT constraint feasibility.
const source=actual??{status:"FEASIBLE",assignments:routine.activities.filter(a=>a.kind==="class").slice(0,1).map(a=>({activity:a.id,date:routine.calendar[0].id,teacher:teachers[0].id,kind:"class",start:460,end:500,period_count:1,groups:a.groups,subject:a.subject,mode:"teach"})),weekly_off:[]};
source.schedule_kind="routine";
const saved={snapshot:routine,result:source};
assert.deepEqual(monthWeeks("2027-05").mondays.length,6);
assert.deepEqual(monthWeeks("2027-05").start,"2027-04-25");
assert.deepEqual(monthWeeks("2027-05").end,"2027-06-05");
assert.throws(()=>monthWeeks("2027-13"),/valid planning month/);
const dir=mkdtempSync(join(tmpdir(),"month-test-"));
let calls=0;
let lastTeam=new Set();
const solve=async p=>{
 calls++;
 if(calls>1)assert.deepEqual(new Set(p.teachers.filter(t=>t.duty_history?.holiday_recent===1).map(t=>t.id)),lastTeam);
 if(actual){
  const f=join(dir,"week.json");writeFileSync(f,JSON.stringify(validatePlan(p,master)));
  const cp=spawnSync("python",["-m","optimizer",f,"--seconds","15"],{encoding:"utf8",maxBuffer:12_000_000});
  assert.equal(cp.status,0,cp.stderr||cp.stdout);const out=JSON.parse(cp.stdout);lastTeam=new Set(out.assignments.filter(a=>a.kind==="holiday_duty").map(a=>a.teacher));return out;
 }
 // Fixed lesson and duty records stand in for a verified solver response.
 const assignments=p.activities.map((a,i)=>({activity:a.id,kind:a.kind,date:a.dates[0],teacher:a.preferred_teacher??teachers[i%teachers.length].id,start:a.windows?.[0][0]??0,end:a.windows?.[0][1]??1440,period_count:a.kind==="class"?a.min_count:0,groups:a.groups??[],subject:a.subject??null,mode:a.mode}));
 const weekly_off=assignments.filter(a=>a.kind==="holiday_duty").map((a,i)=>({teacher:a.teacher,duty_date:a.date,date:p.calendar[i+1].id}));
 lastTeam=new Set(assignments.filter(a=>a.kind==="holiday_duty").map(a=>a.teacher));
 return {status:"FEASIBLE",assignments,weekly_off};
};
try{
 const may=await buildOperationsMonth(master,"routine",saved,"2027-05",undefined,false,solve);
 assert.equal(calls,6);assert.equal(may.snapshot.calendar.length,42);
 assert.equal(may.result.weekly_off.length,36);
 assert.equal(may.result.assignments.filter(a=>a.kind==="class").length,source.assignments.filter(a=>a.kind==="class").length*6);
 assert.equal(may.result.assignments.filter(a=>a.kind==="mod").length,36);
 assert.deepEqual(may.result.workload,recount(may.result));
 const june=await buildOperationsMonth(master,"routine",saved,"2027-06",may,false,solve);
 assert.equal(calls,6+monthWeeks("2027-06").mondays.length-1);
 const boundary=(r)=>r.assignments.filter(a=>a.date>="2027-05-30"&&a.date<="2027-06-05");
 assert.deepEqual(boundary(may.result),boundary(june.result));
 for(const t of june.snapshot.teachers)for(const kind of ["mod","holiday_duty"]){
  assert.equal(t.duty_history[kind],(may.snapshot.teachers.find(x=>x.id===t.id).duty_history?.[kind]??0)+may.result.assignments.filter(a=>a.kind===kind&&a.teacher===t.id&&a.date<"2027-05-30").length);
 }
 assert.equal(new Set(june.snapshot.activities.map(a=>a.id)).size,june.snapshot.activities.length);
 await assert.rejects(buildOperationsMonth(master,"routine",saved,"2027-05",may,false,solve),/already covered/);
 await assert.rejects(buildOperationsMonth(master,"routine",saved,"2027-07",june,false,async()=>({status:"UNKNOWN",assignments:[],weekly_off:[]})),/No monthly draft/);
 // Calendar-month counts exclude boundary dates; full-week scope retains them.
 const rows=workloadRows(may.result,"month","2027-05");
 assert.equal(rows.reduce((n,r)=>n+r.counts.mod,0),may.result.assignments.filter(a=>a.kind==="mod"&&a.date.startsWith("2027-05")).length);
 assert.equal(reportingWeeks(may.result).length,6);
 console.log("PASS: "+(actual?"CP-SAT":"fixture")+" 42-day month, complete weeks, exact regular placements, overlapping-month reuse, cumulative duty history, failed-week rejection and month workload");
}finally{rmSync(dir,{recursive:true,force:true});}
