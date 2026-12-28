// Synthetic reviewed import: the same six-day setup used by the website.
import assert from "node:assert/strict";
import {makeRoutine} from "../src/lib/recurring-schedule.ts";
import {validatePlan} from "../src/lib/schedule-plan.ts";
import {groupDescription} from "../src/lib/schedule-views.ts";
import {preflight} from "../src/lib/plan-editor.ts";
const names=["Physics","Chemistry","Mathematics","English","Computer","Art","PE","SUPW"];
const subjects=names.map(name=>({id:name,name}));
const teachers=names.flatMap((subject,i)=>[{
 id:"t"+i,code:"T"+i,full_name:"Mr. Sample "+i,subject,designation:i<4?"PGT "+subject:"TGT "+subject,
 is_active:true,max_main_periods:36,max_remedial:5,max_evening:4
}]);
teachers.push({...teachers[2],id:"juniorMath",code:"JM",designation:"TGT Maths"});
const classes=[{id:"senior",name:"XI-SCI",group_type:"Senior",display_order:1},
 {id:"junior",name:"VI-A",group_type:"Junior",display_order:2}];
const mappings=[];
const add=(cid,subject,periods,tid,parallel_group)=>mappings.push({
 id:cid+"-"+subject,class_id:cid,subject_id:subject,teacher_id:tid,periods_per_week:periods,
 allocations:[{source:"reviewed_excel",teacher_id:tid,periods_per_week:periods,parallel_group}]
});
add("senior","Physics",4,"t0","PHY/CHEM");
add("senior","Chemistry",4,"t1","PHY/CHEM");
for(const [subject,count] of Object.entries({Mathematics:8,English:8,Computer:8,Art:8,PE:6,SUPW:6}))
 add("senior",subject,count,"t"+names.indexOf(subject));
add("junior","Mathematics",6,"juniorMath");
// No subject name implicitly creates a daily rule. Only imported or edited settings do.
mappings.find(m=>m.class_id==="junior").allocations[0].daily_pattern={days:6,reference_period:3};
mappings.find(m=>m.class_id==="senior"&&m.subject_id==="Art").allocations[0].daily_pattern={days:6,reference_period:4};
mappings.find(m=>m.class_id==="senior"&&m.subject_id==="English").allocations[0].daily_pattern={days:6};
const master={teachers,subjects,classes,mappings};
const {plan}=makeRoutine(master,"2026-12-28");
const rotations=plan.activities.filter(a=>a.practical);
assert.equal(rotations.length,4);
const groups=plan.groups.filter(g=>g.class_id==="senior");
assert(groups.every(g=>["Batch A","Batch B"].includes(g.facets["PHY/CHEM"])));
for(const g of groups){
 const rows=rotations.filter(a=>a.groups.includes(g.id));
 assert.equal(rows.length,2);assert.deepEqual(new Set(rows.map(a=>a.subject)),new Set(["Physics","Chemistry"]));
 assert(rows.every(a=>a.min_count===2&&a.max_count===2&&a.block_periods===2));
 assert.equal(plan.activities.filter(a=>a.kind==="class"&&a.groups.includes(g.id)).reduce((n,a)=>n+a.min_count,0),48);
}
for(const key of new Set(rotations.map(a=>a.parallel_key)))assert.equal(rotations.filter(a=>a.parallel_key===key).length,2);
const jr=plan.activities.find(a=>a.kind==="class"&&a.subject==="Mathematics"&&a.groups.some(g=>g.startsWith("junior:")));
assert(jr.grade_pool.includes("juniorMath"));assert(!jr.grade_pool.includes("t2"));assert(jr.core_daily);assert.equal(jr.reference_period,3);assert.equal(jr.min_teaching_days,6);assert.equal(jr.fixed_period,undefined);
const art=plan.activities.find(a=>a.subject==="Art"&&a.kind==="class");
assert(art.core_daily);assert.equal(art.reference_period,4);
const english=plan.activities.find(a=>a.subject==="English"&&a.kind==="class");
assert(!english.core_daily);assert.equal(english.min_teaching_days,6);
const math=plan.activities.find(a=>a.subject==="Mathematics"&&a.kind==="class"&&a!==jr);
assert(!math.core_daily);assert.equal(math.min_teaching_days,undefined);
assert(!rotations.some(a=>a.core_daily||a.min_teaching_days));
const display={status:"FEASIBLE",assignments:[],weekly_off:[],group_labels:Object.fromEntries(plan.groups.map(g=>[g.id,g.label])),
 report_metadata:{calendar:[],periods:{},teachers:[],classes,groups:plan.groups}};
assert.equal(groupDescription(display,groups.map(g=>g.id)),"XI-SCI");
assert.equal(groupDescription(display,rotations[0].groups),"XI-SCI Batch A");
assert.equal(groupDescription(display,groups.filter(g=>g.gender==="male").map(g=>g.id)),"XI-SCI boys");
console.log("PASS: verified rotation, exact curriculum totals, grade pool, and readable whole-class / practical labels");
