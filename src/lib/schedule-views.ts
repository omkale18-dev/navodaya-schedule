// One read-only projection for the UI and dated Excel reports.
// Never infer assignments or consult mutable master records for historical versions.
import { clock, kindLabels, type Assignment, type SolveResult } from "./schedule-plan.ts";

export const workloadKinds = ["class","remedial","evening","mod","holiday_duty","weekly_off"] as const;
export type WorkloadKind = typeof workloadKinds[number];
export type WorkloadScope = "horizon"|"week"|"month";
export type ReportScope = "class"|"teacher"|"day";
export type GridColumn = {key:string;label:string;start?:number;end?:number;gap?:boolean};
export type GridRow = {key:string;label:string;detail?:string;cells:string[]};
export type ReportGrid = {title:string;rowLabel:string;columns:GridColumn[];rows:GridRow[];note?:string};
export const dayName = (d:string) => new Date(d+"T00:00:00Z").toLocaleDateString("en-IN",{weekday:"short",timeZone:"UTC"});
export const dateLabel = (d:string) => dayName(d)+" "+d;
export const scheduleDayLabel=(r:SolveResult,d:string)=>r.schedule_kind==="routine"?dayName(d):dateLabel(d);
export const timeLabel = (a:Assignment) => a.kind==="mod"?"Daily duty":clock(a.start)+"–"+clock(a.end);
export const assignmentLabel = (r:SolveResult,a:Assignment) => r.activity_labels?.[a.activity]??(a.kind==="holiday_duty"?a.activity.replace(/^holiday:/,""):kindLabels[a.kind]);
export const teacherName = (r:SolveResult,id:string) => r.teacher_labels?.[id]??r.report_metadata?.teachers.find(t=>t.id===id)?.full_name??id;
export const teacherCode = (r:SolveResult,id:string) => r.report_metadata?.teachers.find(t=>t.id===id)?.code??teacherName(r,id).split(" — ")[0];
export const designation = (r:SolveResult,id:string) => r.report_metadata?.teachers.find(t=>t.id===id)?.designation??"";
export const subjectName = (r:SolveResult,a:Assignment) => a.subject?(r.subject_labels?.[a.subject]??a.subject)+(a.mode==="supervise"?" · supervised revision":""):(a.kind==="remedial"||a.kind==="class"&&a.mode==="supervise")?"Supervised study":"";
export const groupName = (r:SolveResult,id:string) => r.group_labels?.[id]??id;
const unique = <T,>(a:T[])=>[...new Set(a)];
export const reportDates = (r:SolveResult) => unique([...(r.report_metadata?.calendar.map(d=>d.id)??[]),...r.assignments.map(a=>a.date),...r.weekly_off.flatMap(o=>[o.date,o.duty_date])]).sort();
export const teachingDates = (r:SolveResult) => unique(r.report_metadata?.calendar.filter(d=>d.teaching).map(d=>d.id)??r.assignments.filter(a=>a.kind==="class").map(a=>a.date)).sort();
export const teacherIds = (r:SolveResult) => unique([...Object.keys(r.teacher_labels??{}),...(r.report_metadata?.teachers.map(t=>t.id)??[]),...r.assignments.map(a=>a.teacher),...r.weekly_off.map(o=>o.teacher)]).sort((a,b)=>(r.report_metadata?.teachers.find(t=>t.id===a)?.serial_no??99999)-(r.report_metadata?.teachers.find(t=>t.id===b)?.serial_no??99999)||teacherName(r,a).localeCompare(teacherName(r,b),undefined,{numeric:true}));
export function reportClasses(r:SolveResult) {
  const meta=r.report_metadata;
  if(meta) return [...meta.classes].sort((a,b)=>a.display_order-b.display_order||a.name.localeCompare(b.name)).map(c=>({id:c.id,name:c.name,groups:meta.groups.filter(g=>g.class_id===c.id).map(g=>g.id)})).filter(c=>c.groups.length);
  // Older saved versions have no authoritative class membership or bell grid.
  // Keep atomic group labels intact instead of guessing from IDs or live data.
  return unique([...Object.keys(r.group_labels??{}),...r.assignments.flatMap(a=>a.groups)]).map(id=>({id,name:groupName(r,id),groups:[id]})).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
}
export function groupDescription(r:SolveResult,ids:string[]) {
  const set=new Set(ids), used=new Set<string>(), labels:string[]=[];
  for(const c of reportClasses(r)) {
    const selected=c.groups.filter(g=>set.has(g));
    if(!selected.length)continue;
    if(selected.length===c.groups.length){labels.push(c.name);selected.forEach(g=>used.add(g));continue;}
    const all=r.report_metadata?.groups.filter(g=>c.groups.includes(g.id))??[];
    // A cohort may be a whole elective, practical batch, or gender section.
    // Collapse it only when the exact same atomic membership is represented.
    const dimensions=(g:typeof all[number])=>{
      const explicit={...g.facets,...(g.gender?{"gender":g.gender}: {})};
      if(Object.keys(explicit).length)return explicit as Record<string,string>;
      // Old exports often encoded these dimensions in their display label.
      const label=groupName(r,g.id), facets:Record<string,string>={};
      if(label.startsWith(c.name+" boys"))facets.gender="male";
      else if(label.startsWith(c.name+" girls"))facets.gender="female";
      for(const part of label.split(" · ").slice(1)){const match=part.match(/^(.+)=(.+)$/);if(match)facets[match[1]]=match[2];}
      return facets;
    };
    const selectedMeta=all.filter(g=>set.has(g.id));
    if(selectedMeta.length===selected.length&&selectedMeta.length){
      const first=dimensions(selectedMeta[0]);const common=Object.entries(first).filter(([k,v])=>selectedMeta.every(g=>dimensions(g)[k]===v));
      if(common.length&&all.filter(g=>common.every(([k,v])=>dimensions(g)[k]===v)).length===selected.length){
        const desc=common.map(([k,v])=>k==="gender"?(v==="male"?"boys":"girls"):v.match(/^\d+$/)?k+" "+v:v).join(" · ");
        labels.push(c.name+" "+desc);selected.forEach(g=>used.add(g));continue;
      }
    }
  }
  for(const id of ids) if(!used.has(id)){labels.push(groupName(r,id));used.add(id);}
  return labels.join(", ");
}
const key=(start:number,end:number)=>start+":"+end;
const slot=(start:number,end:number):GridColumn=>({key:key(start,end),label:clock(start)+"–"+clock(end),start,end});
const ordered=(a:GridColumn[])=>[...new Map(a.map(s=>[s.key,s])).values()].sort((a,b)=>a.start!-b.start!||a.end!-b.end!);
function bandSlots(r:SolveResult,ids:string[]) {
  const meta=r.report_metadata;if(!meta)return [];
  const bands=unique(meta.groups.filter(g=>ids.includes(g.id)).map(g=>g.band));
  return ordered(bands.flatMap(b=>(meta.periods[b]??[]).map(w=>slot(w[0],w[1]))));
}
export function assignmentSlots(r:SolveResult,a:Assignment):GridColumn[] {
  const meta=r.report_metadata;
  if(meta&&a.kind==="class"){
    const bands=unique(meta.groups.filter(g=>a.groups.includes(g.id)).map(g=>g.band));
    const slots=(meta.periods[bands[0]]??[]).filter(w=>w[0]>=a.start&&w[1]<=a.end&&bands.every(b=>(meta.periods[b]??[]).some(x=>x[0]===w[0]&&x[1]===w[1]))).map(w=>slot(w[0],w[1]));
    if(slots.length===a.period_count&&slots.length&&slots[0].start===a.start&&slots.at(-1)?.end===a.end&&slots.every((w,i)=>!i||slots[i-1].end===w.start))return slots;
  }
  return [slot(a.start,a.end)];
}
const classRelevant=(a:Assignment,ids:string[])=>a.groups.some(g=>ids.includes(g));
function academicColumns(r:SolveResult,groups?:string[]) {
  const assignments=r.assignments.filter(a=>a.kind==="class"&&(!groups||classRelevant(a,groups)));
  const base=groups?bandSlots(r,groups):bandSlots(r,r.report_metadata?.groups.map(g=>g.id)??[]);
  const slots=ordered([...base,...assignments.flatMap(a=>assignmentSlots(r,a))]);
  // Clock columns remain exact. Class grids also show breaks when a single band's
  // saved bell intervals exactly match the grid (no guessing for old results).
  const singleBand=!!groups&&base.length>0&&slots.length===base.length&&slots.every((s,i)=>s.key===base[i].key)&&slots.every((s,i)=>!i||slots[i-1].end!<=s.start!);
  if(!singleBand)return slots;
  return slots.flatMap((s,i)=>[
    ...(i&&slots[i-1].end!<s.start!?[{key:"gap:"+slots[i-1].end+":"+s.start,label:"Break\n"+clock(slots[i-1].end!)+"–"+clock(s.start!),gap:true}]:[]),
    {...s,label:"P"+(i+1)+"\n"+s.label},
  ]);
}
const extras:GridColumn[]=[{key:"remedial",label:"Remedial"},{key:"evening",label:"Evening study"}];
const dutyColumn:GridColumn={key:"duties",label:"Duty / weekly off"};
const countLabel=(a:Assignment)=>a.period_count>1?" ("+a.period_count+"-period block)":"";
function classText(r:SolveResult,a:Assignment,ids:string[],compact=false){
  let description=groupDescription(r,a.groups.filter(g=>ids.includes(g)));
  if(compact){const c=reportClasses(r).find(c=>ids.every(g=>c.groups.includes(g)));if(c&&description.startsWith(c.name+" "))description=description.slice(c.name.length+1);}
  const qualifier=ids.every(g=>a.groups.includes(g))?"":compact?" · "+description:"\n"+description;
  return (a.kind==="evening"?"Supervision":subjectName(r,a))+" ("+teacherCode(r,a.teacher)+")"+(a.replaced_teacher?(compact?" for ":" · cover for ")+teacherCode(r,a.replaced_teacher):"")+(compact&&a.period_count>1?" ×"+a.period_count:countLabel(a))+qualifier;
}
const teacherText=(r:SolveResult,a:Assignment)=>groupDescription(r,a.groups)+"\n"+subjectName(r,a)+countLabel(a)+(a.replaced_teacher?" · cover for "+teacherCode(r,a.replaced_teacher):"");
export function formatSessions(r:SolveResult,as:Assignment[],kind:"remedial"|"evening",groups?:string[],compact=false) {
  return as.filter(a=>a.kind===kind).sort((a,b)=>a.start-b.start||groupDescription(r,a.groups).localeCompare(groupDescription(r,b.groups),undefined,{numeric:true})||teacherName(r,a.teacher).localeCompare(teacherName(r,b.teacher))).map(a=>
    timeLabel(a)+(compact?" ":"\n")+(groups?classText(r,a,groups,compact):groupDescription(r,a.groups)+(kind==="remedial"?(compact?" · ":"\n")+subjectName(r,a):"")+(a.replaced_teacher?(compact?" for ":" · cover for ")+teacherCode(r,a.replaced_teacher):""))
  ).join(compact?"\n":"\n\n");
}
function duties(r:SolveResult,as:Assignment[],teacher:string,date:string){
  return [...as.filter(a=>a.kind==="mod"||a.kind==="holiday_duty").map(a=>assignmentLabel(r,a)+(a.kind==="holiday_duty"?" "+timeLabel(a):"")),
    ...r.weekly_off.filter(o=>o.teacher===teacher&&o.date===date).map(o=>"Weekly off (duty "+o.duty_date+")")].join("\n");
}
export function buildGrid(r:SolveResult,scope:ReportScope,id:string,compact=false):ReportGrid {
  const classes=reportClasses(r),cls=classes.find(c=>c.id===id);
  const groups=scope==="class"?cls?.groups??[]:undefined;
  const columns=[...academicColumns(r,groups),...extras,...(scope==="class"||r.schedule_kind==="routine"?[]:[dutyColumn])];
  const dates=scope==="class"?teachingDates(r):reportDates(r);
  const selectors=scope==="day"?teacherIds(r).map(t=>({id:t,date:id,label:teacherName(r,t),detail:designation(r,t)})):dates.map(d=>({id:scope==="teacher"?id:"",date:d,label:scheduleDayLabel(r,d),detail:undefined}));
  const rows=selectors.map(s=>{
    const as=r.assignments.filter(a=>a.date===s.date&&(groups?classRelevant(a,groups):a.teacher===s.id));
    const cells=columns.map(c=>{
      if(c.gap)return "";
      if(c.key==="remedial"||c.key==="evening")return formatSessions(r,as,c.key,groups,compact);
      if(c.key==="duties")return duties(r,as,s.id,s.date);
      return as.filter(a=>a.kind==="class"&&assignmentSlots(r,a).some(w=>w.key===c.key)).map(a=>groups?classText(r,a,groups,compact):compact?teacherText(r,a).replaceAll(" (2-period block)"," ×2").replaceAll(" · cover for "," for "):teacherText(r,a)).join(compact?"\n":"\n\n");
    });
    return {key:scope==="day"?s.id:s.date,label:s.label,detail:s.detail,cells};
  });
  return {title:scope==="class"?cls?.name??id:scope==="teacher"?teacherName(r,id):scheduleDayLabel(r,id),rowLabel:scope==="day"?"Teacher":r.schedule_kind==="routine"?"Day":"Date",columns,rows,
    note:!r.report_metadata?"Older saved version: groups and actual assignment intervals are shown without reconstructing class membership or bell periods.":undefined};
}
export function orderedAssignments(r:SolveResult,assignments:Assignment[]=r.assignments){
  const order=new Map(reportClasses(r).flatMap((c,i)=>c.groups.map(g=>[g,i] as const)));
  const rank=(a:Assignment)=>Math.min(...a.groups.map(g=>order.get(g)??99999),99999);
  return [...assignments].sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start||rank(a)-rank(b)||groupDescription(r,a.groups).localeCompare(groupDescription(r,b.groups),undefined,{numeric:true})||assignmentLabel(r,a).localeCompare(assignmentLabel(r,b))||teacherName(r,a.teacher).localeCompare(teacherName(r,b.teacher)));
}
export function sessionGrid(r:SolveResult,kind:"remedial"|"evening",dates:string[],compact=false):ReportGrid{
  return {title:kind==="remedial"?"Remedial & supervised study":"Evening study supervision",rowLabel:"Class",columns:dates.map(d=>({key:d,label:scheduleDayLabel(r,d)})),
    rows:reportClasses(r).map(c=>({key:c.id,label:c.name,cells:dates.map(d=>formatSessions(r,r.assignments.filter(a=>a.date===d&&a.groups.some(g=>c.groups.includes(g))),kind,c.groups,compact))}))};
}
export function reportingWeeks(r:SolveResult){
  const dates=r.schedule_kind==="routine"?teachingDates(r):reportDates(r);
  const groups=new Map<string,string[]>();
  for(const d of dates){const key=r.schedule_kind==="routine"?"routine":weekStart(d);const xs=groups.get(key)??[];xs.push(d);groups.set(key,xs);}
  return [...groups].map(([id,dates])=>({id,dates,label:id==="routine"?"Regular week":dates[0]+" – "+dates.at(-1)}));
}
export function weekStart(date:string){
  const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10);
}
export function workloadBuckets(r:SolveResult,scope:WorkloadScope) {
  if(scope==="horizon")return [{id:"horizon",label:"Planning horizon"}];
  const dates=reportDates(r);
  return unique(dates.map(d=>scope==="week"?weekStart(d):d.slice(0,7))).map(id=>({id,label:scope==="week"?"Duty week of "+id:id}));
}
export function workloadRows(r:SolveResult,scope:WorkloadScope="horizon",bucket="horizon"){
  const matches=(date:string)=>scope==="horizon"||bucket===(scope==="week"?weekStart(date):date.slice(0,7));
  const counts=new Map<string,Record<WorkloadKind,number>>();
  for(const id of teacherIds(r))counts.set(id,{class:0,remedial:0,evening:0,mod:0,holiday_duty:0,weekly_off:0});
  for(const a of r.assignments)if(matches(a.date))counts.get(a.teacher)![a.kind]+=a.kind==="class"?a.period_count:1;
  for(const o of r.weekly_off)if(matches(o.date))counts.get(o.teacher)!.weekly_off++;
  return [...counts].map(([id,counts])=>{
    const rows=r.assignments.filter(a=>a.teacher===id&&matches(a.date)&&a.kind!=="mod");
    const daily=new Map<string,number>();
    for(const a of rows)daily.set(a.date,(daily.get(a.date)??0)+a.end-a.start);
    return {id,counts,assignedMinutes:[...daily.values()].reduce((n,m)=>n+m,0),
      peakDailyMinutes:Math.max(0,...daily.values())};
  });
}
export function combinedDuties(r:SolveResult){
  return reportDates(r).map(date=>{
    const as=orderedAssignments(r,r.assignments.filter(a=>a.date===date));
    return {date,mod:as.filter(a=>a.kind==="mod"),holiday:as.filter(a=>a.kind==="holiday_duty"),evening:as.filter(a=>a.kind==="evening"),off:r.weekly_off.filter(o=>o.date===date).sort((a,b)=>teacherName(r,a.teacher).localeCompare(teacherName(r,b.teacher)))};
  });
}

// A replacement is a dated change from the regular teacher, not a new lesson.
// Only identify weekly-off coverage when the saved entitlement actually matches.
export function coverRows(r:SolveResult){
  return r.assignments.filter(a=>a.replaced_teacher&&a.replaced_teacher!==a.teacher).map(a=>{
    const original=a.replaced_teacher!;
    const off=r.weekly_off.find(o=>o.teacher===original&&o.date===a.date);
    return {assignment:a,original,replacement:a.teacher,reason:off?"Compensatory weekly off":"Other dated cover",dutyDate:off?.duty_date};
  }).sort((a,b)=>a.assignment.date.localeCompare(b.assignment.date)||a.assignment.start-b.assignment.start||a.original.localeCompare(b.original));
}

/** Preserve the actual duty entitlement and its configured house/class assignment. */
export function weeklyOffRows(r:SolveResult){
  return [...r.weekly_off].sort((a,b)=>a.date.localeCompare(b.date)||teacherName(r,a.teacher).localeCompare(teacherName(r,b.teacher))).map(off=>{
    const duties=r.assignments.filter(a=>a.kind==="holiday_duty"&&a.teacher===off.teacher&&a.date===off.duty_date);
    const groups=unique(duties.flatMap(a=>a.groups));
    const covers=coverRows(r).filter(c=>c.original===off.teacher&&c.assignment.date===off.date);
    return {off,house:duties.map(a=>assignmentLabel(r,a)).join(", "),supervision:groups.length?groupDescription(r,groups):"Not specified",dutyTime:unique(duties.map(timeLabel)).join(", "),covered:covers.length};
  });
}
export function dutyMonthLabel(r:SolveResult,d:string){
  return r.operations_month&&!d.startsWith(r.operations_month)?"Boundary week":"";
}
