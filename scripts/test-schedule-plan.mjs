import assert from "node:assert/strict";
import { makePlan, validatePlan } from "../src/lib/schedule-plan.ts";

const master = {
  teachers: [
    { id:"t1",code:"A",full_name:"Teacher A",subject:"Physics",is_active:true,max_main_periods:30,max_remedial:4,max_evening:4 },
    { id:"t2",code:"B",full_name:"Teacher B",subject:"Chemistry",is_active:false,max_main_periods:30,max_remedial:4,max_evening:4 },
  ],
  classes:[{id:"c1",name:"XI-SCI",group_type:"Senior",display_order:1}],
  subjects:[{id:"p",name:"Physics"},{id:"c",name:"Chemistry"},{id:"a",name:"Art"}],
  mappings:[{id:"m1",class_id:"c1",subject_id:"p",teacher_id:"t1",periods_per_week:6},
            {id:"m2",class_id:"c1",subject_id:"c",teacher_id:"t2",periods_per_week:6}],
};
const {plan} = makePlan(master,"2026-12-21");
assert.equal(plan.calendar[0].id,"2026-12-20");
assert.deepEqual(new Set(plan.activities.map(a=>a.kind)),new Set(["class","remedial","evening","mod","holiday_duty"]));
assert.equal(plan.activities.filter(a=>a.kind==="holiday_duty").length,6);
assert.equal(plan.activities.filter(a=>a.kind==="class")[0].min_count,5);
assert.equal(plan.teachers[0].gender,undefined);
assert.equal(plan.teachers[1].active,false);
assert.equal(plan.subjects.find(s=>s.id==="a").demanding,false);
assert.equal(plan.choice_sets.length,5);
const changed=structuredClone(plan);changed.teachers[1].active=true;
changed.policy.fill_all_academic=false;changed.policy.max_main_daily=99;
const approved=validatePlan(changed,master);
assert.equal(approved.teachers[1].active,false);
assert.equal(approved.policy.max_main_daily,6);
assert.equal(approved.policy.fill_all_academic,true);
assert.deepEqual(approved.policy.critical_subject_pairs,[["p","c"]]);
const unknown=structuredClone(plan);unknown.groups[0].class_id="missing";
assert.throws(()=>validatePlan(unknown,master),/Unknown class/);
const noSubject=structuredClone(plan);noSubject.activities=noSubject.activities.filter(a=>a.id!=="class:m1");
assert.throws(()=>validatePlan(noSubject,master),/Missing required class/);
const parallel=structuredClone(master);parallel.mappings[0].allocations=[{teacher_id:"t1",parallel_group:"pair"}];
assert.throws(()=>validatePlan(plan,parallel),/Configure split student groups/);
const noEvening=structuredClone(plan);noEvening.activities=noEvening.activities.filter(a=>a.kind!=="evening");
assert.throws(()=>validatePlan(noEvening,master),/Missing evening study/);
const noRemedial=structuredClone(plan);noRemedial.choice_sets=noRemedial.choice_sets.slice(1);
assert.throws(()=>validatePlan(noRemedial,master),/Missing required remedial session/);
const noDuty=structuredClone(plan);noDuty.activities=noDuty.activities.filter(a=>a.id!=="holiday:Aravali");
assert.throws(()=>validatePlan(noDuty,master),/six separate holiday-duty roles/);
console.log("PASS: live IDs, calendar, all five modules, subject bounds, approval safeguards, hard rules and unresolved split rejection");
