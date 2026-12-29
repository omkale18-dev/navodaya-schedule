// A monthly plan is assembled from verified Sunday–Saturday duty weeks.
// The regular timetable is never regenerated; each solve keeps its weekly limits.
import {makeOperationalWeek} from "./recurring-schedule.ts";
import type {Master, Plan, SolveResult} from "./schedule-plan.ts";
type Saved={snapshot:Plan;result:SolveResult};
const shift=(d:string,n:number)=>new Date(Date.parse(d+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
export function monthWeeks(month:string){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month.slice(0,4)<"1900"||month.slice(0,4)>"9998")throw Error("Select a valid planning month.");
  const first=month+"-01", next=new Date(first+"T00:00:00Z");next.setUTCMonth(next.getUTCMonth()+1);
  const last=shift(next.toISOString().slice(0,10),-1);
  const start=shift(first,-new Date(first+"T00:00:00Z").getUTCDay());
  const end=shift(last,6-new Date(last+"T00:00:00Z").getUTCDay());
  const mondays:string[]=[];for(let d=shift(start,1);d<=end;d=shift(d,7))mondays.push(d);
  return {month,first,last,start,end,mondays};
}
export function recount(result:SolveResult){
  const totals:NonNullable<SolveResult["workload"]>={};
  for(const a of result.assignments){const t=totals[a.teacher]??={};t[a.kind]=(t[a.kind]??0)+(a.kind==="class"?a.period_count:1);}
  for(const o of result.weekly_off){const t=totals[o.teacher]??={};t.weekly_off=(t.weekly_off??0)+1;}
  return totals;
}
function sliceWeek(saved:Saved,monday:string):Saved{
  const start=shift(monday,-1),end=shift(monday,5);
  const inWeek=(d:string)=>d>=start&&d<=end;
  const snapshot=structuredClone(saved.snapshot);
  snapshot.calendar=snapshot.calendar.filter(d=>inWeek(d.id));
  if(snapshot.calendar.length!==7)throw Error("Existing boundary week is incomplete.");
  snapshot.activities=snapshot.activities.filter(a=>a.dates.some(inWeek));
  snapshot.locked=[];snapshot.locked_weekly_off=[];snapshot.choice_sets=[];
  const result={...saved.result,assignments:saved.result.assignments.filter(a=>inWeek(a.date)),weekly_off:saved.result.weekly_off.filter(o=>inWeek(o.date))};
  result.workload=recount(result);
  return {snapshot,result};
}
export async function buildOperationsMonth(master:Master,routineId:string,routine:Saved,month:string,previous:Saved|undefined,
  allowOffSupervision:boolean,solve:(plan:Plan)=>Promise<SolveResult>):Promise<Saved>{
  const range=monthWeeks(month);
  const previousEnd=previous?.snapshot.calendar.map(d=>d.id).sort().at(-1);
  const previousStart=previous?.snapshot.calendar.map(d=>d.id).sort()[0];
  if(previousEnd&&previousEnd>=range.end)throw Error("This month is already covered by the current published plan. Choose a later month; use dated substitutions for changes.");
  if(previousEnd&&previousEnd>=range.start&&previousStart!>range.start)throw Error("This month starts before the current published schedule. Choose a later month to avoid changing already published duties.");
  const parts:Saved[]=[];
  let prior=previous;
  for(const monday of range.mondays){
    const end=shift(monday,5);
    if(previous&&previousEnd&&end<=previousEnd){
      parts.push(sliceWeek(previous,monday));continue;
    }
    const plan=makeOperationalWeek(master,routineId,routine.snapshot,routine.result,monday,prior);
    if(allowOffSupervision)plan.policy={...plan.policy,allow_off_supervision:true};
    // Prefix IDs before the solve so every activity and cover is unique across weeks.
    for(const a of plan.activities)a.id=monday+":"+a.id;
    let result:SolveResult;
    try {result=await solve(plan);}
    catch(error){throw Error("Week of "+monday+" ("+(parts.length+1)+"/"+range.mondays.length+"): "+(error instanceof Error?error.message:"Optimizer request failed")+" No monthly draft was saved; published timetable unchanged.");}
    if(!["OPTIMAL","FEASIBLE"].includes(result.status))throw Error("Week of "+monday+": "+(result.message??"No verified schedule found")+". No monthly draft was saved.");
    const byActivity=new Map<string,SolveResult["assignments"]>();
    for(const a of result.assignments){const rows=byActivity.get(a.activity)??[];rows.push(a);byActivity.set(a.activity,rows);}
    for(const a of plan.activities.filter(a=>a.preferred_teacher)){
      const rows=byActivity.get(a.id)??[];
      if(rows.length!==1||rows[0].date!==a.dates[0]||rows[0].start!==a.windows?.[0][0]||rows[0].end!==a.windows?.[0][1]||
        rows[0].subject!==(a.subject??null)||rows[0].kind!==a.kind||rows[0].groups.length!==a.groups?.length||!rows[0].groups.every(g=>a.groups?.includes(g)))
        throw Error("Week of "+monday+": a verified result did not preserve the regular timetable. No monthly draft was saved.");
    }
    const preferred=new Map(plan.activities.map(a=>[a.id,a.preferred_teacher]));
    for(const a of result.assignments){const t=preferred.get(a.activity);if(t&&t!==a.teacher)a.replaced_teacher=t;}
    prior={snapshot:plan,result};parts.push(prior);
  }
  const snapshot=structuredClone(parts[0].snapshot);
  snapshot.operations_month=month;
  snapshot.calendar=parts.flatMap(p=>p.snapshot.calendar);
  snapshot.activities=parts.flatMap(p=>p.snapshot.activities);
  if(new Set(snapshot.activities.map(a=>a.id)).size!==snapshot.activities.length||snapshot.calendar.length!==range.mondays.length*7||new Set(snapshot.calendar.map(d=>d.id)).size!==snapshot.calendar.length)throw Error("Duplicate or incomplete monthly records; no draft was saved.");
  snapshot.policy={...snapshot.policy,allow_off_supervision:allowOffSupervision};
  snapshot.off_supervision_dates=parts.flatMap(p=>p.snapshot.off_supervision_dates?.filter(d=>p.snapshot.calendar.some(c=>c.id===d))??(p.snapshot.policy?.allow_off_supervision===true?p.snapshot.calendar.map(d=>d.id):[]));
  snapshot.locked=[];snapshot.locked_weekly_off=[];snapshot.choice_sets=[];
  // Carry cumulative duty history without double-counting the boundary week
  // that is present in both consecutive monthly versions.
  if(previous)for(const t of snapshot.teachers)for(const kind of ["mod","holiday_duty"] as const){
    t.duty_history??={};
    const old=previous.snapshot.teachers.find(x=>x.id===t.id)?.duty_history?.[kind]??0;
    const past=previous.result.assignments.filter(a=>a.teacher===t.id&&a.kind===kind&&a.date<range.start).length;
    t.duty_history[kind]=old+past;
  }
  const result:SolveResult={status:"FEASIBLE", schedule_kind:"operations",operations_month:month,
    diagnostics:["All complete duty weeks independently verified; monthly rotation is not a jointly optimized solution.",...parts.flatMap(p=>(p.result.diagnostics??[]).map(d=>"Week "+p.snapshot.calendar[0].id+": "+d))],
    assignments:parts.flatMap(p=>p.result.assignments),weekly_off:parts.flatMap(p=>p.result.weekly_off)};
  result.workload=recount(result);
  return {snapshot,result};
}
