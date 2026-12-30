// School-shaped synthetic input. No historic or live teacher identities.
// Keep this fixture on the same makePlan / validatePlan / editor path as the app.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { makePlan,validatePlan } from "../src/lib/schedule-plan.ts";
import { makeRoutine } from "../src/lib/recurring-schedule.ts";
import { splitEntireClass,mergeClassLessons,refreshSmartRemedial,preflight } from "../src/lib/plan-editor.ts";

const juniors={"Maths":6,"English":6,"Hindi":6,"Science":6,"Social Science":6,"Marathi":4,"Computer":4,"Art":2,"Music":2,"SUPW":2,"PR":4};
const middle={"Maths":8,"English":6,"Hindi":6,"Science":8,"Social Science":6,"Computer":4,"Art":2,"SUPW":2,"PR":6};
const sci={"Physics":8,"Chemistry":8,"Maths":8,"English":6,"Hindi":4,"Computer":4,"PR":4,"SUPW":2,"Healthcare":2,"Art":2};
const commerce={"Accountancy":8,"Business Studies":8,"Economics":8,"English":6,"Hindi":4,"Computer":4,"PR":4,"SUPW":2,"Healthcare":2,"Art":2};
const counts={"Maths":4,"English":4,"Hindi":3,"Science":3,"Social Science":3,"Marathi":2,"Computer":3,"Art":2,"Music":1,"SUPW":2,"PR":3,"Healthcare":1,"Physics":2,"Chemistry":2,"Biology":1,"Accountancy":1,"Business Studies":1,"Economics":1};
const subjects=Object.keys(counts).map((name,i)=>({id:"s"+i,name}));
const sid=name=>subjects.find(s=>s.name===name).id;
const teachers=Object.entries(counts).flatMap(([subject,n])=>Array.from({length:n},(_,i)=>({
  id:"t-"+sid(subject)+"-"+(i+1),code:"T-"+sid(subject)+"-"+(i+1),full_name:"Synthetic "+subject+" "+(i+1),subject,is_active:true,
  max_main_periods:30,max_remedial:5,max_evening:3,designation:"Synthetic teacher"
})));
const routineQuality=process.argv.includes("--routine-quality");
const names=["VI-A","VI-B","VII-A","VII-B","VIII-A","VIII-B","IX-A","IX-B","X-A","X-B","XI-SCI","XI-COM","XII-SCI","XII-COM"];
const classes=names.map((name,i)=>({id:"c"+(i+1),name,group_type:i<6?"Junior":"Senior",display_order:i+1}));
const mappings=classes.flatMap((c,i)=>{
  const curriculum=i<6?juniors:i<10?middle:c.name.includes("SCI")?sci:commerce;
  assert.equal(Object.values(curriculum).reduce((a,b)=>a+b,0),48);
  // XI Science has disjoint maths and biology elective batches.
  const entries=Object.entries(!routineQuality&&i===10?{...curriculum,Biology:8}:curriculum);
  return entries.map(([name,periods],j)=>({id:c.id+"-"+sid(name),class_id:c.id,subject_id:sid(name),teacher_id:teachers.filter(t=>t.subject===name)[(i+j)%counts[name]].id,periods_per_week:periods}));
});
const master={teachers,classes,subjects,mappings};
const {plan}=routineQuality?makeRoutine(master,"2026-12-28"):makePlan(master,"2026-12-28");
const roles=["remedial","evening","mod","holiday_duty"];
for(const [i,t] of plan.teachers.entries()){t.gender=i%2?"female":"male";t.roles=[...roles];t.duty_history={mod:i%4,holiday_duty:i%3};}
if(routineQuality){
  assert.deepEqual(preflight(plan),[]);
  const checked=validatePlan(plan,master);
  assert.equal(checked.groups.length,28);
  assert.equal(checked.calendar.length,6);
  // The production database uses UUIDs and retains inactive historical teachers.
  // Short synthetic IDs alone missed a multi-megabyte eligibility-list regression.
  const large=structuredClone(master);
  let sequence=0;
  const uuid=()=>"00000000-0000-4000-8000-"+String(++sequence).padStart(12,"0");
  const remap=rows=>new Map(rows.map(r=>{const old=r.id;r.id=uuid();return [old,r.id];}));
  const teacherIds=remap(large.teachers), subjectIds=remap(large.subjects), classIds=remap(large.classes);
  for(const m of large.mappings){
    m.id=uuid();m.teacher_id=teacherIds.get(m.teacher_id);
    m.subject_id=subjectIds.get(m.subject_id);m.class_id=classIds.get(m.class_id);
  }
  for(let i=0;large.teachers.length<73;i++){
    large.teachers.push({...large.teachers[i],id:uuid(),code:"INACTIVE-"+i,is_active:false});
  }
  const expanded=makeRoutine(large,"2026-12-28").plan;
  for(const [i,t] of expanded.teachers.entries()){
    t.gender=i%2?"female":"male";t.roles=[...roles];
  }
  const validated=validatePlan(expanded,large);
  const byTeacher=new Map(validated.teachers.map(t=>[t.id,t]));
  for(const a of validated.activities){
    for(const id of [...(a.grade_pool??[]),...(a.grade_preferred??[])]){
      const t=byTeacher.get(id);
      assert(t.active&&t.subjects.includes(a.subject));
      assert(a.kind==="class"||t.roles.includes(a.kind));
    }
  }
  assert.deepEqual(preflight(validated),[]);
  assert(JSON.stringify(expanded).length<1_800_000,"UUID plan exceeds the website request limit");
  assert(Buffer.byteLength(JSON.stringify({snapshot:validated,seconds:180}))<2_000_000,"UUID plan exceeds Python request limit");
  console.log("PASS: 73-record UUID school plan fits the website and scheduler request limits",JSON.stringify(expanded).length);
  if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(checked));
  console.log("PASS: revised 14-section synthetic regular timetable setup");
  process.exit(0);
}
// A real leave pattern; the substitute pool must absorb it.
plan.teachers.find(t=>t.id===teachers.find(t=>t.subject==="Maths").id).unavailable_dates=["2026-12-29"];
plan.teachers.find(t=>t.id===teachers.find(t=>t.subject==="Science").id).unavailable_dates=["2026-12-31"];
splitEntireClass(plan,"c11",["Maths","Biology"]);
for(const [name,batch] of [["Maths","Maths"],["Biology","Biology"]]){
  const a=plan.activities.find(x=>x.id==="class:c11-"+sid(name));
  a.groups=plan.groups.filter(g=>g.class_id==="c11"&&g.label.endsWith(" · "+batch)).map(g=>g.id);
  assert.equal(a.groups.length,2);
  // Equal elective exposure helps require parallel coverage.
  a.min_count=a.max_count=a.target_count=8;
}
const practical=plan.activities.find(a=>a.id==="class:c11-"+sid("Computer"));
practical.block_periods=2;practical.min_count=practical.max_count=practical.target_count=4;
mergeClassLessons(plan,"class:c1-"+sid("SUPW"),"class:c2-"+sid("SUPW"));
refreshSmartRemedial(plan);
assert.deepEqual(preflight(plan),[]);
const checked=validatePlan(plan,master);
assert.equal(checked.groups.length,30);
assert.equal(checked.calendar.filter(d=>d.teaching).length,6);
assert.equal(checked.choice_sets.length,94);
assert.equal(checked.activities.filter(a=>a.kind==="evening").length,48);
assert.equal(checked.activities.filter(a=>a.kind==="holiday_duty").length,6);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(checked));
console.log("PASS: app-generated school-shaped input",JSON.stringify({sections:classes.length,teachers:teachers.length,groups:checked.groups.length,activities:checked.activities.length,remedial_sessions:checked.choice_sets.length,evening_sessions:48}));
