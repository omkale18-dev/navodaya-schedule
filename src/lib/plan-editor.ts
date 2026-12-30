import { type Plan, type Activity, type Group, type Kind, type SolveResult, isDemanding, activityTeacherPool } from "./schedule-plan.ts";

export const DEFAULT_BELLS: Record<string, number[][]> = {
  junior: [[460,500],[540,580],[580,620],[620,655],[655,690],[700,740],[740,780],[780,820]],
  senior: [[460,500],[500,540],[580,620],[620,655],[655,690],[700,740],[740,780],[780,820]],
};
export const teachingDates = (p: Plan) => p.calendar.filter(d=>d.teaching).map(d=>d.id).sort();
const weekStart = (d: string) => {
  const n = new Date(d+"T00:00:00Z"); n.setUTCDate(n.getUTCDate()-(n.getUTCDay()+6)%7); return n.toISOString().slice(0,10);
};
const shift = (date: string, n: number) => {
  const d = new Date(date+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);
};
const dateDiff = (a: string,b: string) => (Date.parse(a)-Date.parse(b))/86400000;
export const weekday = (d: string) => new Date(d+"T00:00:00Z").toLocaleDateString("en-IN",{weekday:"short",timeZone:"UTC"});
export const unique = <T,>(a: T[]) => [...new Set(a)];
export function nextId(p: Plan, prefix: string) {
  let i=1;
  const ids = new Set([...p.groups.map(g=>g.id),...p.activities.map(a=>a.id),...(p.choice_sets??[]).map(c=>c.id)]);
  while(ids.has(prefix+":"+i)) i++;
  return prefix+":"+i;
}

// Editing a requirement deliberately releases only its date-specific locks.
// Nothing here writes or changes a stored/published schedule.
export function releaseLocks(p: Plan, ids: string[]) {
  const set = new Set(ids); p.locked = (p.locked??[]).filter(l=>!set.has(l.activity));
}
export function removeActivities(p: Plan, ids: string[]) {
  const set = new Set(ids);
  p.activities = p.activities.filter(a=>!set.has(a.id));
  p.choice_sets = (p.choice_sets??[]).map(c=>({...c,activities:c.activities.filter(id=>!set.has(id))}))
    .filter(c=>c.activities.length>0);
  releaseLocks(p,ids);
}
export function splitStudentGroup(p: Plan, groupId: string, labels: string[]) {
  const original = p.groups.find(g=>g.id===groupId);
  if(!original) throw Error("Student group not found.");
  const names = labels.map(s=>s.trim()).filter(Boolean);
  if(names.length<2 || names.length>6 || new Set(names).size!==names.length)
    throw Error("Enter 2–6 distinct group names.");
  if(p.groups.length + names.length - 1 > 200) throw Error("Too many student groups.");
  const children: Group[] = names.map((label,i)=>({...original,
    id:nextId(p,"subgroup:"+original.class_id+":"+original.gender+":"+(i+1)),
    label:(original.label??original.id)+" · "+label,facets:{...original.facets,["custom-"+Object.keys(original.facets??{}).length]:label}}));
  if(new Set(children.map(g=>g.id)).size!==children.length) throw Error("Duplicate group IDs.");
  p.groups = p.groups.flatMap(g=>g.id===groupId?children:[g]);
  const changed: string[]=[];
  for(const a of p.activities) if(a.groups?.includes(groupId)) {
    a.groups=unique(a.groups.flatMap(id=>id===groupId?children.map(c=>c.id):[id])); changed.push(a.id);
  }
  releaseLocks(p,changed);
}
export function splitEntireClass(p: Plan,classId: string,labels: string[]) {
  const ids=p.groups.filter(g=>g.class_id===classId).map(g=>g.id);
  if(!ids.length) throw Error("No groups for that class.");
  // Each existing disjoint gender group is split the same way so cross-gender
  // elective groups can be selected accurately without duplicating students.
  const copy=structuredClone(p);
  for(const id of ids) splitStudentGroup(copy,id,labels);
  Object.assign(p,copy);
}
export function mergeClassLessons(p: Plan, keepId: string, otherId: string) {
  const a=p.activities.find(x=>x.id===keepId), b=p.activities.find(x=>x.id===otherId);
  if(!a||!b||a.id===b.id||a.kind!=="class"||b.kind!=="class"||a.subject!==b.subject||
    [...a.dates].sort().join(",")!==[...b.dates].sort().join(",")||
    a.min_count!==b.min_count||a.max_count!==b.max_count||(a.target_count??a.min_count)!==(b.target_count??b.min_count)||
    (a.block_periods??1)!==(b.block_periods??1)) throw Error("Combined lessons must share subject, dates, period ranges and block length.");
  if(!!a.core_daily!==!!b.core_daily||(a.min_teaching_days??0)!==(b.min_teaching_days??0)||a.fixed_period!==b.fixed_period)
    throw Error("Combined lessons must share minimum teaching days and fixed-period rules.");
  if(a.groups?.some(g=>b.groups?.includes(g))) throw Error("Combined lessons must use disjoint student groups.");
  if(a.eligible_teachers&&b.eligible_teachers) {
    const common=a.eligible_teachers.filter(t=>b.eligible_teachers!.includes(t));
    if(!common.length) throw Error("There is no teacher eligible for both lessons.");
    a.eligible_teachers=common;
  } else if(b.eligible_teachers) a.eligible_teachers=[...b.eligible_teachers];
  if(a.reference_period!==b.reference_period)delete a.reference_period;
  a.groups=unique([...(a.groups??[]),...(b.groups??[])]);
  releaseLocks(p,[keepId,otherId]);removeActivities(p,[otherId]);
}

// Clone dated coverage and its choice sets. IDs are remapped; no locks are copied.
function cloneDayActivities(p: Plan, source: string, target: string, kinds: Kind[]) {
  const existing=p.activities.filter(a=>a.dates.length===1&&a.dates[0]===source&&kinds.includes(a.kind));
  const remap=new Map<string,string>();
  for(const a of existing) {
    const id=nextId(p,a.kind+":"+target);
    p.activities.push({...structuredClone(a),id,dates:[target]});remap.set(a.id,id);
  }
  for(const c of [...(p.choice_sets??[])]) if(c.activities.length&&c.activities.every(id=>remap.has(id))) {
    p.choice_sets??=[];p.choice_sets.push({...c,id:nextId(p,"choice:"+target),activities:c.activities.map(id=>remap.get(id)!)});
  }
}
export function setTeachingDay(p: Plan,date: string,on: boolean) {
  const d=p.calendar.find(x=>x.id===date);
  if(!d||Boolean(d.teaching)===on) return;
  if(on) {
    if(d.holiday_duty) throw Error("Turn off holiday duty before making this a teaching day.");
    const reference=p.calendar.find(x=>x.teaching&&weekStart(x.id)===weekStart(date));
    if(!reference) throw Error("At least one configured teaching day is needed in this week.");
    d.teaching=true;d.require_mod=true;d.require_remedial=new Date(date).getUTCDay()!==6;
    for(const a of p.activities.filter(a=>a.kind==="class"&&a.dates.some(x=>weekStart(x)===weekStart(date)))) a.dates=unique([...a.dates,date]).sort();
    cloneDayActivities(p,reference.id,date,["evening","mod",...(d.require_remedial?["remedial" as const]:[])]);
    if(d.require_remedial&&!p.activities.some(a=>a.kind==="remedial"&&a.dates.includes(date))) {
      const source=p.calendar.find(x=>x.teaching&&p.activities.some(a=>a.kind==="remedial"&&a.dates.includes(x.id)));
      if(source) cloneDayActivities(p,source.id,date,["remedial"]);
    }
  } else {
    if(teachingDates(p).length<=1) throw Error("Keep at least one teaching day.");
    d.teaching=false;d.require_mod=false;d.require_remedial=false;
    const affected=p.activities.filter(a=>a.kind!=="holiday_duty"&&a.dates.includes(date));
    for(const a of affected) a.dates=a.dates.filter(x=>x!==date);
    removeActivities(p,affected.filter(a=>!a.dates.length).map(a=>a.id));
    p.locked=(p.locked??[]).filter(l=>l.date!==date);
    p.locked_weekly_off=(p.locked_weekly_off??[]).filter(l=>l.date!==date);
  }
}
export function setRemedialDay(p: Plan,date:string,on:boolean) {
  const d=p.calendar.find(x=>x.id===date);
  if(!d?.teaching) throw Error("Remedial sessions need a teaching day.");
  if(!on) {
    removeActivities(p,p.activities.filter(a=>a.kind==="remedial"&&a.dates.length===1&&a.dates[0]===date).map(a=>a.id));
    d.require_remedial=false;
  } else {
    if(!p.activities.some(a=>a.kind==="remedial"&&a.dates.includes(date))) {
      const src=p.calendar.find(x=>x.id!==date&&x.teaching&&p.activities.some(a=>a.kind==="remedial"&&a.dates.length===1&&a.dates[0]===x.id));
      if(!src) throw Error("Configure at least one remedial session using the Activities form.");
      cloneDayActivities(p,src.id,date,["remedial"]);
    }
    d.require_remedial=true;
  }
}
export const HOLIDAY_ROLES = ["Aravali","Nilgiri","Shivalik","Udaygiri","Girls-1","Girls-2"];
export function setHolidayDuty(p: Plan,date:string,on:boolean) {
  const d=p.calendar.find(x=>x.id===date);
  if(!d) throw Error("Unknown day.");
  if(on&&d.teaching) throw Error("A holiday-duty date must be a non-teaching day.");
  if(on) {
    const followingWeek=shift(weekStart(date),7);
    if(!teachingDates(p).some(x=>weekStart(x)===followingWeek))
      throw Error("Include teaching days in the following week before assigning this holiday duty.");
    d.holiday_duty=true;d.holiday_team_size=6;
    if(!p.activities.some(a=>a.kind==="holiday_duty"&&a.dates.includes(date))) for(const name of HOLIDAY_ROLES) {
      p.activities.push({id:nextId(p,"holiday:"+name+":"+date),kind:"holiday_duty",dates:[date],min_count:1,max_count:1,
        label:name,gender:name.startsWith("Girls")?"female":"male",windows:[[630,750]]});
    }
  } else {
    d.holiday_duty=false;
    removeActivities(p,p.activities.filter(a=>a.kind==="holiday_duty"&&a.dates.length===1&&a.dates[0]===date).map(a=>a.id));
    p.locked_weekly_off=(p.locked_weekly_off??[]).filter(l=>l.duty_date!==date);
  }
}
export function copyEveningDay(p: Plan,source:string) {
  if(!p.activities.some(a=>a.kind==="evening"&&a.dates.length===1&&a.dates[0]===source))
    throw Error("Choose a day with an evening schedule.");
  for(const date of teachingDates(p).filter(d=>d!==source)) {
    removeActivities(p,p.activities.filter(a=>a.kind==="evening"&&a.dates.length===1&&a.dates[0]===date).map(a=>a.id));
    cloneDayActivities(p,source,date,["evening"]);
  }
}
export function remedialSubjects(p:Plan,groups:string[]) {
  return p.subjects.filter(s=>isDemanding(s.name)&&groups.length>0&&groups.every(g=>p.activities.some(a=>a.kind==="class"&&a.subject===s.id&&a.groups?.includes(g)))).map(s=>s.id);
}
export function setRemedialChoice(p: Plan,choiceId:string,mode:"smart"|"study"|"teach",subject?:string) {
  const choice=p.choice_sets?.find(c=>c.id===choiceId);
  if(!choice) throw Error("Remedial session not found.");
  const old=p.activities.filter(a=>choice.activities.includes(a.id));
  if(old.some(a=>a.kind!=="remedial")) throw Error("This choice is not a remedial session.");
  const ref=old[0];if(!ref) throw Error("Remedial session has no options.");
  const groupIds=ref.groups??[];
  const subjects=remedialSubjects(p,groupIds);
  const options: (string|undefined)[]=mode==="smart"?[...subjects,undefined]:mode==="study"?[undefined]:[subject];
  if(mode==="teach"&&(!subject||!subjects.includes(subject))) throw Error("Select a demanding subject taught to this group.");
  removeActivities(p,old.map(a=>a.id));p.choice_sets??=[];
  const ids:string[]=[];
  for(const sub of options) {
    const id=nextId(p,"remedial:"+ref.dates[0]);ids.push(id);
    p.activities.push({id,kind:"remedial",dates:[...ref.dates],groups:[...groupIds],windows:structuredClone(ref.windows),
      subject:sub,mode:sub?"teach":"supervise",min_count:0,max_count:1,target_count:0,priority:sub?1:2});
  }
  p.choice_sets.push({id:choiceId,activities:ids,count:1});
}
export function refreshSmartRemedial(p:Plan) {
  for(const c of [...(p.choice_sets??[])]) {
    const options=p.activities.filter(a=>c.activities.includes(a.id));
    if(options.length<2||!options.every(a=>a.kind==="remedial")||!options.some(a=>a.mode==="supervise"))continue;
    const invalid=options.filter(a=>a.mode==="teach"&&!remedialSubjects(p,a.groups??[]).includes(a.subject??""));
    if(invalid.length)removeActivities(p,invalid.map(a=>a.id));
  }
}
export function addRemedialSession(p: Plan,date:string,groups:string[],window:number[],mode:"smart"|"study"|"teach",subject?:string) {
  if(!groups.length) throw Error("Choose a student group.");
  if(!p.calendar.some(d=>d.id===date&&d.teaching)) throw Error("Choose a teaching day.");
  const id=nextId(p,"remedial:"+date);
  p.activities.push({id,kind:"remedial",dates:[date],groups:[...groups],windows:[window],min_count:0,max_count:1,mode:"supervise",target_count:0});
  const choice=nextId(p,"choice:"+date);p.choice_sets??=[];p.choice_sets.push({id:choice,activities:[id],count:1});
  setRemedialChoice(p,choice,mode,subject);
  return choice;
}
export function updateRemedialSession(p: Plan,choiceId:string,groups:string[],window:number[]) {
  const c=p.choice_sets?.find(x=>x.id===choiceId);if(!c||!groups.length) throw Error("Select a student group.");
  for(const a of p.activities.filter(a=>c.activities.includes(a.id))) {a.groups=[...groups];a.windows=[window];}
  releaseLocks(p,c.activities);
}

// Carry reviewed structure, not last week's decisions. Only the server uses
// this after checking the live master revision and authorized published ID.
export function reuseWeek(source: Plan,result: SolveResult,monday:string) {
  const oldMonday=teachingDates(source).map(weekStart)[0];
  if(!oldMonday||!/^\d{4}-\d{2}-\d{2}$/.test(monday)||new Date(monday).toISOString().slice(0,10)!==monday||new Date(monday).getUTCDay()!==1)
    throw Error("Select a valid Monday.");
  const delta=dateDiff(monday,oldMonday);
  if(delta<=0 || shift([...source.calendar.map(d=>d.id)].sort()[0],delta)<=[...source.calendar.map(d=>d.id)].sort().at(-1)!) throw Error("Choose a later teaching week to reuse this setup.");
  const p=structuredClone(source);
  for(const d of p.calendar) d.id=shift(d.id,delta);
  for(const a of p.activities) a.dates=a.dates.map(d=>shift(d,delta));
  p.locked=[];p.locked_weekly_off=[];
  const dates=new Set(p.calendar.map(d=>d.id));
  for(const t of p.teachers) {
    t.unavailable_dates=(t.unavailable_dates??[]).filter(d=>dates.has(d));
    t.duty_history={...t.duty_history};
    for(const kind of ["mod","holiday_duty"] as const) t.duty_history[kind]=(t.duty_history[kind]??0)+(result.assignments.filter(a=>a.teacher===t.id&&a.kind===kind).length);
  }
  return p;
}

export type PlanIssue={section:"staff"|"classes"|"activities",message:string};
export function preflight(p:Plan):PlanIssue[] {
  const issues:PlanIssue[]=[];
  const push=(section:PlanIssue["section"],message:string)=>issues.push({section,message});
  const dates=teachingDates(p),active=p.teachers.filter(t=>t.active);
  const validWindow=(w:number[])=>Array.isArray(w)&&w.length===2&&w.every(Number.isSafeInteger)&&w[0]>=0&&w[1]<=1440&&w[0]<w[1];
  for(const [band,windows] of Object.entries(p.periods??DEFAULT_BELLS)) {
    if(!windows.length||windows.some((w,i)=>!validWindow(w)||(i>0&&w[0]<windows[i-1][1]))||windows.some((w,i)=>i>0&&w[0]>windows[i-1][1]&&w[0]-windows[i-1][1]<10)||!windows.some((w,i)=>i>0&&w[0]-windows[i-1][1]>=10))
      push("activities","Check "+band+" bell timings: periods must be contiguous or separated by breaks of at least 10 minutes, with at least one recess.");
  }
  for(const t of active) {
    if((t.roles.includes("evening")||t.roles.includes("holiday_duty"))&&!t.gender) push("staff","Confirm gender for teacher "+t.id+".");
    for(const key of ["max_main_weekly","max_remedial_weekly","max_evening_weekly"] as const) {
      const n=t[key];if(n!==undefined&&(!Number.isSafeInteger(n)||n<0))push("staff","Invalid weekly capacity for "+t.id+".");
    }
  }
  for(const g of p.groups) for(const week of unique(dates.map(weekStart))) {
    const rows=p.activities.filter(a=>a.kind==="class"&&a.groups?.includes(g.id)&&a.dates.some(d=>weekStart(d)===week));
    const total=dates.filter(d=>weekStart(d)===week).length*((p.periods??DEFAULT_BELLS)[g.band]?.length??0);
    const min=rows.reduce((n,a)=>n+a.min_count,0),max=rows.reduce((n,a)=>n+a.max_count,0);
    if(total<=0||total<min||total>max) push("classes",`${g.label??g.id}: ${total} slots in week ${week}; approved ranges cover ${min}–${max}.`);
  }
  const elig=(a:Activity) => active.filter(t=>(!a.gender||a.gender===t.gender)&&(!activityTeacherPool(a)||activityTeacherPool(a)!.includes(t.id))&&
    (a.kind==="class"||t.roles.includes(a.kind))&&(!(a.kind==="class"&&a.mode!=="supervise"||a.mode==="teach")||!!a.subject&&t.subjects.includes(a.subject))&&
    a.dates.some(d=>!t.unavailable_dates?.includes(d))&&
    (a.kind!=="class"||t.max_main_weekly===undefined||t.max_main_weekly>0)&&
    (a.kind!=="remedial"||t.max_remedial_weekly===undefined||t.max_remedial_weekly>0)&&
    (a.kind!=="evening"||t.max_evening_weekly===undefined||t.max_evening_weekly>0));
  // Each mandatory class requirement consumes teacher periods once, even
  // for combined groups. Compare minimum demand to an optimistic upper
  // bound on qualified/available staffing; this cannot reject a feasible plan.
  const subjectLoad=new Map<string,{subject:string;week:string;needed:number;staff:Map<string,Set<string>>}>();
  for(const a of p.activities.filter(a=>a.kind==="class"&&a.subject&&a.dates.length)){
    const subject=a.subject!, week=weekStart(a.dates[0]), key=subject+":"+week;
    const row=subjectLoad.get(key)??{subject,week,needed:0,staff:new Map<string,Set<string>>()};
    row.needed+=a.min_count;
    for(const t of elig(a)){
      const available=row.staff.get(t.id)??new Set<string>();
      for(const d of a.dates)if(dates.includes(d)&&!t.unavailable_dates?.includes(d))available.add(d);
      row.staff.set(t.id,available);
    }
    subjectLoad.set(key,row);
  }
  for(const row of subjectLoad.values()){
    const cap=[...row.staff].reduce((n,[id,days])=>n+Math.min(days.size*6,active.find(t=>t.id===id)?.max_main_weekly??Infinity),0);
    if(row.needed>cap)push("staff",`${p.subjects.find(s=>s.id===row.subject)?.name??row.subject}: need at least ${row.needed} teaching periods in week ${row.week}, but available qualified capacity is at most ${cap}.`);
  }
  for(const a of p.activities) {
    const label=p.subjects.find(s=>s.id===a.subject)?.name??(a.kind==="holiday_duty"?(a.label??a.id.replace(/^holiday:/,"")):a.kind.replace("_"," "));
    if(!Number.isSafeInteger(a.min_count)||!Number.isSafeInteger(a.max_count)||a.min_count<0||a.max_count<a.min_count||(a.target_count!==undefined&&(a.target_count<a.min_count||a.target_count>a.max_count)))
      push("classes","Invalid period range: "+label);
    if(a.kind!=="class"&&a.kind!=="mod"&&(!a.windows?.length||a.windows.some(w=>!validWindow(w))))
      push("activities","Invalid time window for "+label+" on "+a.dates[0]+".");
    if(a.kind==="remedial"&&a.mode==="teach"&&a.subject&&!remedialSubjects(p,a.groups??[]).includes(a.subject))
      push("activities","Remedial "+label+" on "+a.dates[0]+" includes students not taking that subject. Review the session groups or smart choices.");
    if(["class","remedial","evening"].includes(a.kind)&&!a.groups?.length)push("activities","Choose student groups for "+label+".");
    if(a.min_count>0&&!elig(a).length)push(a.kind==="class"?"staff":"activities","No eligible available teacher for "+label+" ("+a.dates[0]+").");
    if(p.planning_mode==="routine"&&p.policy?.educational_quality&&a.kind==="class"){
      if(a.min_count!==a.max_count||a.target_count!==a.min_count||a.min_count<1)push("classes","Set an exact weekly period count for "+label+".");
      if(a.core_daily&&(a.min_count<a.dates.length||(a.block_periods??1)!==1))push("classes","Same daily slot requires one period on each teaching day: "+label+".");
      if(a.min_teaching_days!==undefined&&(!Number.isInteger(a.min_teaching_days)||a.min_teaching_days<1||a.min_teaching_days>a.dates.length||a.min_teaching_days*(a.block_periods??1)>a.min_count))
        push("classes","Minimum teaching days exceed available days or weekly periods: "+label+".");
    }
    if(a.kind==="class"&&a.block_periods&&Math.ceil(a.min_count/a.block_periods)>Math.floor(a.max_count/a.block_periods))
      push("classes","No whole lesson block fits the range for "+label+".");
  }
  for(const d of p.calendar.filter(d=>d.teaching)) for(const g of p.groups) {
    const covered=p.activities.filter(a=>a.kind==="evening"&&a.dates.length===1&&a.dates[0]===d.id&&a.groups?.includes(g.id)&&a.min_count>0);
    if(covered.length!==1) push("activities",`${g.label??g.id} has ${covered.length} evening groups on ${d.id}; expected one.`);
    if(covered.some(a=>a.gender!==g.gender))push("activities","Evening supervision gender mismatch for "+(g.label??g.id)+".");
    if(d.require_remedial!==false&&new Date(d.id).getUTCDay()!==6) {
      const coveredBy=(a:Activity)=>a.kind==="remedial"&&a.dates.length===1&&a.dates[0]===d.id&&a.groups?.includes(g.id);
      if(!p.activities.some(a=>coveredBy(a)&&a.min_count>0)&&!(p.choice_sets??[]).some(c=>c.activities.length>0&&c.activities.every(id=>p.activities.some(a=>a.id===id&&coveredBy(a)))))
        push("activities","Missing remedial coverage for "+(g.label??g.id)+" on "+d.id+".");
    }
  }
  for(const c of p.choice_sets??[]) {
    const alternatives=p.activities.filter(a=>c.activities.includes(a.id));
    if(alternatives.length!==c.activities.length||!alternatives.length||alternatives.every(a=>!elig(a).length))
      push("activities","No valid available option for a remedial session on "+(alternatives[0]?.dates[0]??"unknown date")+".");
  }
  return uniqueIssues(issues);
}
function uniqueIssues(issues:PlanIssue[]){return [...new Map(issues.map(x=>[x.section+":"+x.message,x])).values()];}

