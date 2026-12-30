// Regular timetable and dated operational weeks share the existing planning contract.
// No school dates or absences are baked into the reusable Monday–Saturday pattern.
import {makePlan, configureGradeEligibility, activityTeacherPool, type Plan, type SolveResult, type Master, type Activity, type Assignment} from "./schedule-plan.ts";

import {DEFAULT_BELLS} from "./plan-editor.ts";
import type {DailyPattern} from "./historical-import.ts";

const shift = (d:string,delta:number) => new Date(Date.parse(d+"T00:00:00Z")+delta*86400000).toISOString().slice(0,10);
const mondayOf=(d:string)=>shift(d,-((new Date(d+"T00:00:00Z").getUTCDay()+6)%7));
const dayDiff=(a:string,b:string)=>(Date.parse(a)-Date.parse(b))/86400000;
const regular=(a:{kind:string})=>["class","remedial","evening"].includes(a.kind);

export function makeRoutine(master:Master, anchor:string) {
  const {plan,warnings}=makePlan(master,anchor);
  plan.planning_mode="routine";
  plan.calendar=plan.calendar.filter(d=>d.teaching).map(d=>({...d,require_mod:false,holiday_duty:false}));
  plan.activities=plan.activities.filter(regular);
  plan.policy={...plan.policy,educational_quality:true,demanding_mode:"consecutive",max_demanding:3};
  // Use the reviewed historical counts as exact requirements. A reviewed
  // administrator can change a count, not an optimizer searching for coverage.
  const days=plan.calendar.map(d=>d.id);
  const patterns=new Map<string,DailyPattern>();
  let observed=false;
  for(const m of master.mappings){
    if(!Array.isArray(m.allocations)||!m.allocations.every(x=>x?.source==="reviewed_excel"))continue;
    for(const x of m.allocations){
      const p=x.daily_pattern as DailyPattern|undefined;
      if(!p)continue;
      const pair=x.parallel_group??"";
      // Rotating lab visits are independent of ordinary daily theory.
      if(pair==="PHY/CHEM")continue;
      const id="class:"+m.id+(pair?":"+pair:"");
      if(p.days!==days.length|| (p.reference_period!==undefined&&(!Number.isInteger(p.reference_period)||p.reference_period<1||p.reference_period>8)))
        throw Error("Invalid imported daily pattern. Re-import the original timetable.");
      const old=patterns.get(id);
      if(old&&(old.days!==p.days||old.reference_period!==p.reference_period))throw Error("Conflicting imported daily pattern. Re-import the original timetable.");
      patterns.set(id,p);observed=true;
    }
  }
  for(const a of plan.activities.filter(a=>a.kind==="class")){
    a.min_count=a.max_count=a.target_count??a.min_count;a.target_count=a.min_count;
    const pattern=patterns.get(a.id);
    if(pattern){
      a.min_teaching_days=pattern.days;
      if(pattern.reference_period!==undefined){
        a.core_daily=true;
        a.reference_period=pattern.reference_period;
      }
    }
  }
  if(!observed)warnings.push("No imported daily patterns are available. Re-import the original CLASS TT or set teaching frequency and same-slot preferences in Curriculum.");
  // Parallel physics/chemistry is a proposed rotating practical, not an
  // exclusive subject choice. Split the 4 paired periods into two 2-period
  // lab visits per batch. Leave genuine electives unchanged.
  for(const c of master.classes){
    const groups=plan.groups.filter(g=>g.class_id===c.id);
    const paired=plan.activities.filter(a=>a.kind==="class"&&a.id.endsWith(":PHY/CHEM")&&a.groups?.some(id=>groups.some(g=>g.id===id)));
    if(paired.length){
      if(paired.length!==2||!paired.every(a=>a.min_count===paired[0].min_count&&a.min_count%2===0)||!groups.every(g=>g.facets?.["PHY/CHEM"]))
        throw Error(c.name+": Physics/Chemistry practical rotation needs two matched, even weekly period counts. Review the imported curriculum.");

      const names=paired.map(a=>plan.subjects.find(s=>s.id===a.subject)?.name??"");
      if(!names.includes("Physics")||!names.includes("Chemistry"))throw Error(c.name+": review the Physics/Chemistry practical subjects.");
      {
        const batches=[groups.filter(g=>g.facets?.["PHY/CHEM"]==="Physics"),groups.filter(g=>g.facets?.["PHY/CHEM"]==="Chemistry")];
        const count=paired[0].min_count/2;
        plan.activities=plan.activities.filter(a=>!paired.includes(a));
        for(const [i,batch] of batches.entries())for(const a of paired){
          const name=plan.subjects.find(s=>s.id===a.subject)!.name;
          const key=(i===0)===(name==="Physics")?"A":"B";
          plan.activities.push({...a,id:a.id+":batch-"+(i+1),groups:batch.map(g=>g.id),
            label:name+" practical · Batch "+(i===0?"A":"B"),min_count:count,max_count:count,target_count:count,
            block_periods:count%2===0?2:1,practical:true,room:name+" lab",parallel_key:"rotation:"+c.id+":"+key});
        }
        for(const [i,batch] of batches.entries())for(const g of batch)g.facets={...g.facets,"PHY/CHEM":"Batch "+(i===0?"A":"B")};
        warnings.push(c.name+": Physics/Chemistry parallel periods proposed as rotating practical batches; verify the actual lab arrangement.");
      }
    }
    for(const g of groups){
      const gender=g.gender==="male"?"boys":"girls";
      const facets=Object.values(g.facets??{});
      g.label=c.name+" "+gender+(facets.length?" · "+facets.join(" / "):"");
    }
    const totals=groups.map(g=>plan.activities.filter(a=>a.kind==="class"&&a.groups?.includes(g.id)).reduce((n,a)=>n+a.min_count,0));
    const total=days.length*((plan.periods??DEFAULT_BELLS)[groups[0]?.band]?.length??0);
    if(totals.length&&totals.every(n=>n===totals[0])&&totals[0]<total){
      const count=total-totals[0];
      plan.activities.push({id:"study:"+c.id,kind:"class",mode:"supervise",label:"Supervised study",groups:groups.map(g=>g.id),
        dates:days,min_count:count,max_count:count,target_count:count});
      warnings.push(c.name+": "+count+" unallocated academic period(s) proposed as supervised study, rather than increasing another subject.");
    }
  }
  configureGradeEligibility(plan,master);
  warnings.push("Review exact subject counts, grade-qualified teacher pools, imported daily patterns and practical rotations. The engine selects recurring slots unless explicitly locked; at most three consecutive demanding periods.");
  return {plan,warnings:[...warnings,"The reference week is used internally only. This regular timetable repeats Monday–Saturday until changed. Plan duties and substitutions separately."]};
}

export function makeOperationalWeek(master:Master, routineId:string, routine:Plan, result:SolveResult, monday:string,
    previous?:{snapshot:Plan;result:SolveResult}) {
  if(routine.planning_mode!=="routine" || result.schedule_kind!=="routine") throw Error("Publish a regular timetable first.");
  const {plan: fresh}=makePlan(master,monday); // also validates Monday
  if(previous?.snapshot.planning_mode==="operations" && monday<=previous.snapshot.calendar.map(d=>d.id).sort().at(-1)!)
    throw Error("Choose a later teaching week. Use substitutions for changes in the current published duty plan.");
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
    const {core_daily,fixed_period,min_teaching_days,reference_period,...occurrence}=original;
    return {...occurrence,id:"routine-slot:"+i,dates:[shift(a.date,delta)],groups:[...a.groups],
      min_count:count,max_count:count,target_count:count,windows:[[a.start,a.end]],
      preferred_teacher:a.teacher};
  });
  p.activities.push(...fresh.activities.filter(a=>!regular(a)));
  const lastHoliday=previous?.result.assignments.filter(a=>a.kind==="holiday_duty").map(a=>a.date).sort().at(-1);
  const lastTeam=new Set(previous?.result.assignments.filter(a=>a.kind==="holiday_duty"&&a.date===lastHoliday).map(a=>a.teacher)??[]);
  for(const t of p.teachers){
    t.unavailable_dates=[];
    const prior=previous?.snapshot.teachers.find(x=>x.id===t.id);
    t.duty_history={...t.duty_history,...prior?.duty_history};
    for(const kind of ["mod","holiday_duty"] as const)
      t.duty_history[kind]=(t.duty_history[kind]??0)+(previous?.result.assignments.filter(a=>a.kind===kind&&a.teacher===t.id).length??0);
  }
    // Recent duty is a separate flag, not a cumulative count.
  for(const t of p.teachers)t.duty_history={...t.duty_history,holiday_recent:lastTeam.has(t.id)?1:0};
  return p;
}

export type AssignmentKey={activity:string;teacher:string;date:string;start:number};
export const assignmentKey=(a:Assignment):AssignmentKey=>({activity:a.activity,teacher:a.teacher,date:a.date,start:a.start});
export function findAssignment(result:SolveResult,key:AssignmentKey) {
  const a=result.assignments.find(x=>x.activity===key.activity&&x.teacher===key.teacher&&x.date===key.date&&x.start===key.start);
  if(!a||!regular(a)) throw Error("Select a regular lesson or study session from the published duty plan.");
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
  if(plan.planning_mode!=="operations")throw Error("Publish the dated duty plan before making daily substitutions.");
  const selected=findAssignment(result,key), activity=plan.activities.find(a=>a.id===selected.activity);
  if(!activity)throw Error("Activity is not part of the approved plan.");
  const intendedMode=activity.mode??(selected.kind==="class"?"teach":"supervise");
  const sameWeek=(a:Assignment)=>mondayOf(a.date)===mondayOf(selected.date);
  return plan.teachers.flatMap(t=>{
    const qualified=(!activityTeacherPool(activity)||activityTeacherPool(activity)!.includes(t.id))&&
      (intendedMode!=="teach"||!!selected.subject&&t.subjects.includes(selected.subject));
    // A weekly-off revision can be moved to another approved free supervisor,
    // or restored to real teaching by selecting a qualified substitute.
    const revision=!qualified&&(plan.off_supervision_dates?plan.off_supervision_dates.includes(selected.date):plan.policy?.allow_off_supervision===true)&&intendedMode==="teach"&&
      !activity.practical&&!activity.room&&(selected.kind==="class"||selected.kind==="remedial")&&t.roles.includes("remedial")&&
      result.weekly_off.some(o=>o.teacher===(selected.replaced_teacher??selected.teacher)&&o.date===selected.date);
    if(!t.active||t.id===selected.teacher||t.unavailable_dates?.includes(selected.date)||
      result.weekly_off.some(o=>o.teacher===t.id&&o.date===selected.date)||
      (!qualified&&!revision)||
      (activity.gender&&activity.gender!==t.gender)||
      (selected.kind!=="class"&&!t.roles.includes(selected.kind)))return [];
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
    return [{teacher:t.id,dailyClassPeriods:daily,weeklyActivityCount:weekly,mode:revision?"supervise" as const:intendedMode}];
  }).sort((a,b)=>Number(a.mode==="supervise")-Number(b.mode==="supervise")||a.dailyClassPeriods-b.dailyClassPeriods||a.weeklyActivityCount-b.weeklyActivityCount||a.teacher.localeCompare(b.teacher));
}

export function substitute(plan:Plan,result:SolveResult,key:AssignmentKey,replacement:string):SolveResult {
  const selected=findAssignment(result,key);
  const candidate=replacementCandidates(plan,result,key).find(t=>t.teacher===replacement);
  if(!candidate)throw Error("That teacher is no longer an eligible replacement.");
  const next=structuredClone(result);
  next.assignments=next.assignments.map(a=>a.activity===selected.activity&&a.date===selected.date&&a.start===selected.start&&a.teacher===selected.teacher?
    {...a,teacher:replacement,mode:candidate.mode,replaced_teacher:replacement===(a.replaced_teacher??selected.teacher)?undefined:a.replaced_teacher??selected.teacher}:a);
  next.status="FEASIBLE";
  const totals:NonNullable<SolveResult["workload"]>={};
  for(const a of next.assignments){const t=totals[a.teacher]??={};t[a.kind]=(t[a.kind]??0)+(a.kind==="class"?a.period_count:1);}
  for(const o of next.weekly_off){const t=totals[o.teacher]??={};t.weekly_off=(t.weekly_off??0)+1;}
  next.workload=totals;
  return next;
}
