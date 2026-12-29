import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { makePlan, validatePlan, type MasterSnapshot, type Plan, type SolveResult } from "./schedule-plan";

import { DEFAULT_BELLS, reuseWeek } from "./plan-editor";
import { makeRoutine, makeOperationalWeek, replacementCandidates, substitute, type AssignmentKey } from "./recurring-schedule";
import { buildOperationsMonth, monthWeeks } from "./monthly-operations";
import { nextMonday } from "./schedule-plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(x: unknown) {
  if (typeof x !== "string" || !UUID.test(x)) throw new Error("Invalid record ID");
  return x;
}
function object(data: unknown) {
  if (!data || typeof data !== "object") throw new Error("Invalid request");
  return data as Record<string, unknown>;
}
function inputText(x: unknown, limit: number, label="request text") {
  if (typeof x !== "string") throw new Error("Invalid "+label);
  if (x.length > limit) throw new Error(label==="schedule plan"?"Schedule plan exceeds the request size limit. Prepare a fresh plan from current records.":label+" exceeds its size limit.");
  return x;
}
type AuthContext = { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };

async function requireAdmin(context: AuthContext) {
  const { data, error } = await context.supabase.rpc("school_role");
  if (error || data !== "admin") throw new Error("Administrator access required.");
}

async function masterFor(context: AuthContext, year: string) {
  await requireAdmin(context);
  const { data, error } = await context.supabase.rpc("get_schedule_master", { p_year: year });
  if (error || !data) throw new Error(error?.message ?? "School directory unavailable.");
  return data as unknown as MasterSnapshot;
}

async function publishedRecord(context:AuthContext, year:string, id:string) {
  const {data,error}=await context.supabase.from("schedule_versions").select("id,snapshot,result,master_revision,status").eq("id",id).eq("academic_year_id",year).single();
  if(error||!data)throw Error("Saved timetable unavailable.");
  return {id:data.id,status:data.status,revision:data.master_revision,snapshot:data.snapshot as unknown as Plan,result:data.result as unknown as SolveResult};
}
function canonical(value:unknown):string {
  return JSON.stringify(value,(_key,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
async function operationSources(context:AuthContext, year:string, master:MasterSnapshot) {
  if(!master.published_id)throw Error("Publish the regular timetable before planning duties.");
  const current=await publishedRecord(context,year,master.published_id);
  if(current.revision!==master.revision)throw Error("School records changed. Generate a new regular timetable.");
  const routine=current.snapshot.planning_mode==="routine"?current:
    current.snapshot.planning_mode==="operations"&&current.snapshot.routine_id?await publishedRecord(context,year,current.snapshot.routine_id):null;
  if(!routine || routine.revision!==master.revision || routine.status==="draft")throw Error("Generate and publish a regular timetable first.");
  return {routine, previous:current.snapshot.planning_mode==="operations"?current:undefined};
}
async function operationsFor(context:AuthContext,year:string,master:MasterSnapshot,monday:string){
 const {routine,previous}=await operationSources(context,year,master);
 return makeOperationalWeek(master.data,routine.id,routine.snapshot,routine.result,monday,previous);
}
function attachMetadata(plan:Plan,result:SolveResult,master:MasterSnapshot["data"]){
  // Labels are historical display metadata, not optimization inputs.
    result.group_labels = Object.fromEntries(plan.groups.map(g => [g.id, g.label ?? g.class_id]));
    result.teacher_labels = Object.fromEntries(master.teachers.filter(t=>plan.teachers.some(p=>p.id===t.id&&p.active)).map(t => [t.id, t.code + " — " + t.full_name]));
    result.activity_labels = Object.fromEntries(plan.activities.filter(a => a.label).map(a => [a.id, a.label!]));
    result.subject_labels = Object.fromEntries(master.subjects.map(s => [s.id, s.name]));
    result.report_metadata = {
      calendar: plan.calendar.map(({id,teaching,holiday_duty})=>({id,teaching,holiday_duty})),
      groups: plan.groups.map(({id,class_id,band,gender,facets})=>({id,class_id,band,gender,facets})),
      classes: master.classes.map(({id,name,display_order})=>({id,name,display_order})),
      teachers: master.teachers.filter(t=>plan.teachers.some(p=>p.id===t.id&&p.active)).map(({id,code,full_name,designation,serial_no})=>({id,code,full_name,designation,serial_no})),
      periods: plan.periods ?? DEFAULT_BELLS,
    };
}
export const prepareSchedulePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    return { year: uuid(d.year), monday: inputText(d.monday, 10), reusePublished: d.reusePublished === true,
      mode:d.mode==="routine"?"routine":d.mode==="operations"?"operations":"legacy", allowOffSupervision:d.allowOffSupervision===true };
  })
  .handler(async ({ data, context }) => {
    const master = await masterFor(context, data.year);
    if(data.mode==="routine"){
      const proposal=makeRoutine(master.data,nextMonday());
      if(master.published_id){
        const current=await publishedRecord(context,data.year,master.published_id);
        for(const t of proposal.plan.teachers){
          t.duty_history={...current.snapshot.teachers.find(old=>old.id===t.id)?.duty_history};
          for(const kind of ["mod","holiday_duty"] as const)
            t.duty_history[kind]=(t.duty_history[kind]??0)+current.result.assignments.filter(a=>a.teacher===t.id&&a.kind===kind).length;
        }
      }
      return {...proposal,revision:master.revision,publishedId:master.published_id};
    }
    if(data.mode==="operations"){
      const plan=await operationsFor(context,data.year,master,data.monday);
      if(data.allowOffSupervision)plan.policy={...plan.policy,allow_off_supervision:true};
      return {plan,warnings:["Regular lesson times, subjects and student groups are fixed. Duty rotation and earned offs may change the teacher where qualified coverage is needed.",...(data.allowOffSupervision?["Approved backup: supervised revision for unavoidable weekly-off cover. These sessions are not specialist teaching; review them before publishing."]:[])],revision:master.revision,publishedId:master.published_id};
    }
    if (data.reusePublished) {
      if (!master.published_id) throw new Error("Publish a schedule before reusing its setup.");
      const { data: saved, error } = await context.supabase.from("schedule_versions").select("snapshot,result,master_revision").eq("id", master.published_id).eq("academic_year_id", data.year).eq("status", "published").single();
      if (error || !saved) throw new Error("Published setup unavailable.");
      if (saved.master_revision !== master.revision) throw new Error("School records have changed. Prepare from current records instead.");
      const plan = reuseWeek(saved.snapshot as unknown as Plan, saved.result as unknown as SolveResult, data.monday);
      return { plan, warnings: ["Reused reviewed setup; confirm staff leave, calendar and any week-specific teacher restrictions. Old assignment and weekly-off locks were cleared."], revision: master.revision, publishedId: master.published_id };
    }
    return { ...makePlan(master.data, data.monday), revision: master.revision,
      publishedId: master.published_id };
  });

export const generateScheduleDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    if (d.reviewed !== true) throw new Error("Review the planning inputs before generating.");
    return { year: uuid(d.year), planText: inputText(d.planText, 1_800_000, "schedule plan"),
      revision: inputText(d.revision, 32, "school data revision"), publishedId: d.publishedId === null ? null : uuid(d.publishedId) };
  })
  .handler(async ({ data, context }) => {
    const master = await masterFor(context, data.year);
    if (master.revision !== data.revision || master.published_id !== data.publishedId)
      throw new Error("School data or the published schedule changed. Prepare a fresh plan.");
    const submitted=JSON.parse(data.planText) as Plan;
    // Never trust browser edits to the fixed lesson placements or routine reference.
    let candidate=submitted;
    if(submitted.planning_mode==="operations"){
      const monday=submitted.calendar.filter(d=>d.teaching).map(d=>d.id).sort()[0];
      candidate=await operationsFor(context,data.year,master,monday);
      if(submitted.policy?.allow_off_supervision===true)candidate.policy={...candidate.policy,allow_off_supervision:true};
      if(canonical(candidate)!==canonical(submitted))throw Error("Weekly setup changed. Prepare duties again from the regular timetable.");
    }
    const plan = validatePlan(candidate, master.data);
    const { requestSolve } = await import("./scheduling-transport.server");
    // Even with approved backup supervision, try qualified teaching first.
    // Only a proven infeasible strict model or a time-limited search without
    // a verified schedule can trigger the explicitly approved fallback.
    let result: SolveResult;
    if(plan.planning_mode==="operations"&&plan.policy?.allow_off_supervision===true){
      const strict=structuredClone(plan);delete strict.policy!.allow_off_supervision;
      result=await requestSolve(strict,{strictProbe:true});
      if(["INFEASIBLE","UNKNOWN"].includes(result.status))result=await requestSolve(plan);
    }else result=await requestSolve(plan);
    if (!["OPTIMAL", "FEASIBLE"].includes(result.status)) {
      return { id: null, result, message: (result.message ?? "No verified schedule was found. Existing timetable unchanged.")+(plan.planning_mode==="operations"&&!plan.policy?.allow_off_supervision?" If qualified weekly-off cover is impossible, return to Setup and explicitly allow supervised revision as a last resort.":"") };
    }
    if(plan.planning_mode==="routine"&&result.quality?.version!==1)throw Error("The revised educational checks were not returned. Restart the updated scheduler; no draft was saved.");
    if(plan.planning_mode)result.schedule_kind=plan.planning_mode;
    if(plan.planning_mode==="operations"){
      const preferred=new Map(plan.activities.map(a=>[a.id,a.preferred_teacher]));
      for(const a of result.assignments){const t=preferred.get(a.activity);if(t&&a.teacher!==t)a.replaced_teacher=t;}
    }
    attachMetadata(plan,result,master.data);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: id, error } = await supabaseAdmin.rpc("save_schedule_draft", {
      p_year: data.year, p_actor: context.userId, p_revision: master.revision, p_previous: master.published_id,
      p_snapshot: plan as unknown as Json, p_result: result as unknown as Json,
    });
    if (error || !id) throw new Error(error?.message ?? "Could not save the draft. The published schedule is unchanged.");
    return { id, result, message: "Verified draft saved." };
  });

export const generateMonthDraft=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((raw:unknown)=>{
    const d=object(raw);if(d.reviewed!==true)throw Error("Review the monthly plan first.");
    const month=inputText(d.month,7,"month");monthWeeks(month);
    return {year:uuid(d.year),month,allowOffSupervision:d.allowOffSupervision===true};
  })
  .handler(async({data,context})=>{
    const master=await masterFor(context,data.year);
    const {routine,previous}=await operationSources(context,data.year,master);
    const {requestSolve}=await import("./scheduling-transport.server");
    const {snapshot,result}=await buildOperationsMonth(master.data,routine.id,routine,data.month,previous,data.allowOffSupervision,async candidate=>{
      const p=validatePlan(candidate,master.data);
      Object.assign(candidate,p);
      if(p.policy?.allow_off_supervision===true){
        const strict=structuredClone(p);delete strict.policy!.allow_off_supervision;
        const solved=await requestSolve(strict,{strictProbe:true});
        if(!["UNKNOWN","INFEASIBLE"].includes(solved.status))return solved;
      }
      return requestSolve(p);
    });
    attachMetadata(snapshot,result,master.data);
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:id,error}=await supabaseAdmin.rpc("save_schedule_draft",{p_year:data.year,p_actor:context.userId,p_revision:master.revision,p_previous:master.published_id,p_snapshot:snapshot as unknown as Json,p_result:result as unknown as Json});
    if(error||!id)throw Error(error?.message??"Could not save the monthly draft.");
    return {id};
  });

export const publishScheduleDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => ({ id: uuid(object(data).id) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const {data: draft,error: readError}=await context.supabase.from("schedule_versions").select("snapshot,result").eq("id",data.id).single();
    if(readError||!draft)throw Error("Draft unavailable.");
    const snapshot=draft.snapshot as unknown as Plan, check=draft.result as unknown as SolveResult;
    if(snapshot.planning_mode==="routine"&&check.quality?.version!==1)throw Error("Generate a new regular timetable with the revised educational rules before publishing.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: version, error } = await supabaseAdmin.rpc("publish_schedule_draft", {
      p_version: data.id, p_actor: context.userId,
    });
    if (error || !version) throw new Error(error?.message ?? "Could not publish draft.");
    return { id: version };
  });

// Optional technical import: validate before allowing imported data into the editor.
export const reviewImportedPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    return {year: uuid(d.year), planText: inputText(d.planText, 1_800_000, "schedule plan"),
      revision: inputText(d.revision, 32, "school data revision"), publishedId: d.publishedId === null ? null : uuid(d.publishedId)};
  })
  .handler(async ({data, context}) => {
    const master = await masterFor(context, data.year);
    if (master.revision !== data.revision || master.published_id !== data.publishedId)
      throw new Error("School records or published version changed. Prepare a fresh plan.");
    const parsed=JSON.parse(data.planText) as Plan;
    if(parsed.planning_mode==="operations")throw Error("Weekly duties must be prepared from the published regular timetable.");
    return validatePlan(parsed, master.data);
  });


// Substitutions are checked against the saved, verified dated schedule, not
// a client-edited result. Publishing the new draft uses the same stale-version guard.
function selection(d:Record<string,unknown>):AssignmentKey {
  const start=d.start;
  if(typeof start!=="number"||!Number.isInteger(start)||start<0||start>=1440)throw Error("Invalid period start.");
  return {activity:inputText(d.activity,200),teacher:uuid(d.teacher),date:inputText(d.date,10),start};
}
async function currentOperation(context:AuthContext,year:string,version:string){
  const master=await masterFor(context,year);
  if(master.published_id!==version)throw Error("Published schedule changed. Reload the current duty plan.");
  const saved=await publishedRecord(context,year,version);
  if(saved.revision!==master.revision || saved.snapshot.planning_mode!=="operations")throw Error("Publish a current dated duty plan first.");
  return {master,saved};
}
export const suggestSubstitutes=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((raw:unknown)=>{const d=object(raw);return {year:uuid(d.year),version:uuid(d.version),key:selection(object(d.key))};})
  .handler(async({data,context})=>{
    const {saved}=await currentOperation(context,data.year,data.version);
    return replacementCandidates(saved.snapshot,saved.result,data.key);
  });
export const saveSubstitutionDraft=createServerFn({method:"POST"}).middleware([requireSupabaseAuth])
  .inputValidator((raw:unknown)=>{const d=object(raw);return {year:uuid(d.year),version:uuid(d.version),key:selection(object(d.key)),replacement:uuid(d.replacement)};})
  .handler(async({data,context})=>{
    const {saved,master}=await currentOperation(context,data.year,data.version);
    const result=substitute(saved.snapshot,saved.result,data.key,data.replacement);
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:id,error}=await supabaseAdmin.rpc("save_schedule_draft",{p_year:data.year,p_actor:context.userId,p_revision:master.revision,
      p_previous:data.version,p_snapshot:saved.snapshot as unknown as Json,p_result:result as unknown as Json});
    if(error||!id)throw Error(error?.message??"Could not save substitution.");
    return {id};
  });
