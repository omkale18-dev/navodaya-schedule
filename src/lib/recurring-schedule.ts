// Regular timetable and dated operational weeks share the existing planning contract.
// No school dates or absences are baked into the reusable Monday–Saturday pattern.
import {makePlan, type Plan, type SolveResult, type Master, type Activity, type Assignment} from "./schedule-plan.ts";

import {DEFAULT_BELLS} from "./plan-editor.ts";

const shift = (d:string,delta:number) => new Date(Date.parse(d+"T00:00:00Z")+delta*86400000).toISOString().slice(0,10);
const mondayOf=(d:string)=>shift(d,-((new Date(d+"T00:00:00Z").getUTCDay()+6)%7));
const dayDiff=(a:string,b:string)=>(Date.parse(a)-Date.parse(b))/86400000;
const regular=(a:{kind:string})=>["class","remedial","evening"].includes(a.kind);

export function makeRoutine(master:Master, anchor:string) {
  const {plan,warnings}=makePlan(master,anchor);
  plan.planning_mode="routine";
  plan.calendar=plan.calendar.filter(d=>d.teaching).map(d=>({...d,require_mod:false,holiday_duty:false}));
  plan.activities=plan.activities.filter(regular);
  return {plan,warnings:[...warnings,"The reference week is used internally only. This regular timetable repeats Monday–Saturday until changed. Plan duties and substitutions separately."]};
}

export function makeOperationalWeek(master:Master, routineId:string, routine:Plan, result:SolveResult, monday:string,
    previous?:{snapshot:Plan;result:SolveResult}) {
  if(routine.planning_mode!=="routine" || result.schedule_kind!=="routine") throw Error("Publish a regular timetable first.");
  const {plan: fresh}=makePlan(master,monday); // also validates Monday
  if(previous?.snapshot.planning_mode==="operations" && monday<=previous.snapshot.calendar.map(d=>d.id).sort().at(-1)!)
    throw Error("Choose a later teaching week. Use substitutions for changes in the current published week.");
  const anchor=routine.calendar.filter(d=>d.teaching).map(d=>d.id).sort()[0];
  const delta=dayDiff(monday,anchor);
  const p=structuredClone(routine);
  p.planning_mode="operations";p.routine_id=routineId;
  p.calendar=fresh.calendar.map(d=>{const src=routine.calendar.find(x=>shift(x.id,delta)===d.id);return d.teaching?{...d,require_remedial:src?.require_remedial}:d;});
  p.choice_sets=[];p.locked=[];p.locked_weekly_off=[];
  // Each published routine occurrence is fixed at its real clock interval.
  // Its original qualified teacher is preferred, not hard locked: compensatory leave can require cover.
  const source=new Map(routine.activities.map(a=>[a.id,a]));
  p.activities=result.assignments.filter(regular).map((a,i):Activity=>{
    const original=source.get(a.activity);
    if(!original||!a.groups.length) throw Error("Regular timetable is missing an activity.");
    const count=a.kind==="class"?a.period_count:1;
    return {...original,id:"routine-slot:"+i,dates:[shift(a.date,delta)],groups:[...a.groups],
      min_count:count,max_count:count,target_count:count,windows:[[a.start,a.end]],
      preferred_teacher:a.teacher};
  });
  p.activities.push(...fresh.activities.filter(a=>!regular(a)));
  for(const t of p.teachers){
    t.unavailable_dates=[];
    const prior=previous?.snapshot.teachers.find(x=>x.id===t.id);
    t.duty_history={...t.duty_history,...prior?.duty_history};
    for(const kind of ["mod","holiday_duty"] as const)
      t.duty_history[kind]=(t.duty_history[kind]??0)+(previous?.result.assignments.filter(a=>a.kind===kind&&a.teacher===t.id).length??0);
  }
  return p;
}

export type AssignmentKey={activity:string;teacher:string;date:string;start:number};
export const assignmentKey=(a:Assignment):AssignmentKey=>({activity:a.activity,teacher:a.teacher,date:a.date,start:a.start});
export function findAssignment(result:SolveResult,key:AssignmentKey) {
  const a=result.assignments.find(x=>x.activity===key.activity&&x.teacher===key.teacher&&x.date===key.date&&x.start===key.start);
  if(!a||!regular(a)) throw Error("Select a regular lesson or study session from the published week.");
  return a;
}

const overlap=(a:Assignment,b:Assignment)=>a.start<b.end&&b.start<a.end;
// For a class block, use the actual bell intervals (including staggered P2).
function intervals(plan:Plan,a:Assignment):number[][] {
  const b=plan.groups.find(g=>g.id===a.groups[0])?.band;
  const bells=b?plan.periods?.[b]:undefined;
  // Validated result has exact contiguous block size. The shared default grid
  // is supplied below when custom bells are absent.
  const grid=bells??DEFAULT_BELLS[b??""];
  if(!grid)throw Error("Missing saved bell grid.");
  const slots=grid.filter(w=>w[0]>=a.start&&w[1]<=a.end);
  if(slots.length!==a.period_count||slots[0]?.[0]!==a.start||slots.at(-1)?.[1]!==a.end)throw Error("Class block does not match the saved bell grid.");
  return slots;
}

export function replacementCandidates(plan:Plan,result:SolveResult,key:AssignmentKey) {
  if(plan.planning_mode!=="operations")throw Error("Publish the dated weekly duty plan before making daily substitutions.");
  const selected=findAssignment(result,key), activity=plan.activities.find(a=>a.id===selected.activity);
  if(!activity)throw Error("Activity is not part of the approved plan.");
  const sameWeek=(a:Assignment)=>mondayOf(a.date)===mondayOf(selected.date);
  return plan.teachers.flatMap(t=>{
    if(!t.active||t.id===selected.teacher||t.unavailable_dates?.includes(selected.date)||
      result.weekly_off.some(o=>o.teacher===t.id&&o.date===selected.date)||
      (activity.eligible_teachers&&!activity.eligible_teachers.includes(t.id))||
      (activity.gender&&activity.gender!==t.gender)||
      (selected.kind!=="class"&&!t.roles.includes(selected.kind))||
      ((selected.kind==="class"||selected.mode==="teach")&&(!selected.subject||!t.subjects.includes(selected.subject))))return [];
    const assignments=result.assignments.filter(a=>a.teacher===t.id);
    const today=assignments.filter(a=>a.date===selected.date);
    // MOD is an all-day designation but can coexist with teaching/supervision.
    if(today.some(a=>a.kind!=="mod"&&overlap(a,selected)))return [];
    const daily=today.filter(a=>a.kind==="class").reduce((n,a)=>n+a.period_count,0);
    const weekly=assignments.filter(a=>a.kind===selected.kind&&sameWeek(a)).reduce((n,a)=>n+(a.kind==="class"?a.period_count:1),0);
    const cap=selected.kind==="class"?t.max_main_weekly:selected.kind==="remedial"?t.max_remedial_weekly:t.max_evening_weekly;
    if(weekly+(selected.kind==="class"?selected.period_count:1)>(cap??Infinity))return [];
    if(selected.kind==="class"){
      if(daily+selected.period_count>6)return [];
      const slots=[...today.filter(a=>a.kind==="class"),selected].flatMap(a=>intervals(plan,a)).sort((a,b)=>a[0]-b[0]);
      let run=0,last=-1;
      for(const [start,end] of slots){run=start===last?run+1:1;last=end;if(run>3)return [];}
    }
    return [{teacher:t.id,dailyClassPeriods:daily,weeklyActivityCount:weekly}];
  }).sort((a,b)=>a.dailyClassPeriods-b.dailyClassPeriods||a.weeklyActivityCount-b.weeklyActivityCount||a.teacher.localeCompare(b.teacher));
}

export function substitute(plan:Plan,result:SolveResult,key:AssignmentKey,replacement:string):SolveResult {
  const selected=findAssignment(result,key);
  if(!replacementCandidates(plan,result,key).some(t=>t.teacher===replacement))throw Error("That teacher is no longer an eligible replacement.");
  const next=structuredClone(result);
  next.assignments=next.assignments.map(a=>a.activity===selected.activity&&a.date===selected.date&&a.start===selected.start&&a.teacher===selected.teacher?
    {...a,teacher:replacement,replaced_teacher:replacement===(a.replaced_teacher??selected.teacher)?undefined:a.replaced_teacher??selected.teacher}:a);
  next.status="FEASIBLE";
  const totals:NonNullable<SolveResult["workload"]>={};
  for(const a of next.assignments){const t=totals[a.teacher]??={};t[a.kind]=(t[a.kind]??0)+(a.kind==="class"?a.period_count:1);}
  for(const o of next.weekly_off){const t=totals[o.teacher]??={};t.weekly_off=(t.weekly_off??0)+1;}
  next.workload=totals;
  return next;
}
