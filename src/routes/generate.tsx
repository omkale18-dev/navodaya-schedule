import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Wand2, ShieldCheck, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { academicYearsQuery, teachersQuery, classesQuery, scheduleVersionsQuery, readScheduleVersion, publishedScheduleQuery } from "@/lib/queries";
import { prepareSchedulePlan, generateScheduleDraft, generateMonthDraft, publishScheduleDraft, reviewImportedPlan } from "@/lib/scheduling.functions";
import { nextMonday, refreshGradePools, type Plan, type Assignment, type SolveResult } from "@/lib/schedule-plan";
import { preflight, teachingDates, refreshSmartRemedial, type PlanIssue } from "@/lib/plan-editor";
import { ScheduleReport, ScheduleDownload } from "@/components/ScheduleReport";
import { SubstitutionPanel } from "@/components/SubstitutionPanel";
import { monthWeeks } from "@/lib/monthly-operations";
import { ScheduleSetup, field } from "@/components/ScheduleSetup";

export const Route = createFileRoute("/generate")({
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(academicYearsQuery), context.queryClient.ensureQueryData(teachersQuery), context.queryClient.ensureQueryData(classesQuery)]);
  },
  validateSearch: (s:Record<string,unknown>): {version?:string}=>({version:typeof s.version==="string"?s.version:undefined}),
  component: GeneratePage,
});
const steps = ["Setup","Staff","Curriculum","Activities","Review","Results"] as const;
const sectionStep = {staff:1,classes:2,activities:3} as const;
type Review = { id: string; status: string; result: SolveResult; start: string; end: string };
function GeneratePage() {
  const {version:requestedVersion}=Route.useSearch();
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: classes } = useSuspenseQuery(classesQuery);
  const active = years.find(y => y.is_active);
  const versions = useQuery(scheduleVersionsQuery(active?.id ?? null));
  const published=useQuery(publishedScheduleQuery(active?.id??null));
  const qc = useQueryClient();
  const prepare = useServerFn(prepareSchedulePlan), generate = useServerFn(generateScheduleDraft), publish = useServerFn(publishScheduleDraft), importPlan = useServerFn(reviewImportedPlan);
  const generateMonth = useServerFn(generateMonthDraft);
  const [month,setMonth]=useState(()=>nextMonday().slice(0,7));
  const [dutyScope,setDutyScope]=useState<"month"|"week">("month");
  const [monthReviewed,setMonthReviewed]=useState(false);
  const monthRange=useMemo(()=>{try{return monthWeeks(month);}catch{return null;}},[month]);
  const [allowOffSupervision,setAllowOffSupervision]=useState(false);
  const [yearLabel,setYearLabel]=useState("");
  const [monday,setMonday] = useState(nextMonday);
  const [plan,setPlan] = useState<Plan|null>(null);
  const [revision,setRevision] = useState("");
  const [publishedId,setPublishedId] = useState<string|null>(null);
  const [warnings,setWarnings] = useState<string[]>([]);
  const [reviewed,setReviewed] = useState(false);
  const [busy,setBusy] = useState("");
  const [review,setReview] = useState<Review|null>(null);
  const [failure,setFailure] = useState("");
  const [approvePublish,setApprovePublish] = useState(false);
  const [dirty,setDirty] = useState(false);
  const [step,setStep] = useState(0);
  const [technical,setTechnical] = useState("");
  useEffect(()=>{if(requestedVersion)void openVersion(requestedVersion);},[requestedVersion]);
  const teacherNames = useMemo(()=>Object.fromEntries(teachers.map(t=>[t.id,t.code+" — "+t.full_name])),[teachers]);
  const classNames = useMemo(()=>Object.fromEntries(classes.map(c=>[c.id,c.name])),[classes]);
  const issues=useMemo(()=>plan&&!plan.operations_month?preflight(plan):[],[plan]);
  const issueText=(x:PlanIssue)=>Object.entries(teacherNames).reduce((s,[id,name])=>s.replaceAll(id,name),x.message);
  const edit=(fn:(p:Plan)=>void)=>{
    if(!plan||busy)return;
    try { const copy=structuredClone(plan);fn(copy);refreshSmartRemedial(copy);refreshGradePools(copy);setPlan(copy);setReviewed(false);setApprovePublish(false);setDirty(true);setFailure(""); }
    catch(e){setFailure(e instanceof Error?e.message:"Unable to update plan.");}
  };
  const acceptPlan=(p:Plan)=>{setPlan(p);setReviewed(false);setApprovePublish(false);setTechnical("");};
  async function createPlan(mode:"routine"|"operations"="routine") {
    if(!active)return;
    if(plan&&dirty&&!window.confirm("Replace your unsaved planning changes?"))return;
    setBusy("Preparing plan…");setFailure("");
    try {
      const out=await prepare({data:{year:active.id,monday,mode,allowOffSupervision:mode==="operations"&&allowOffSupervision}});
      acceptPlan(out.plan);setRevision(out.revision);setPublishedId(out.publishedId);setWarnings(out.warnings);
      setReview(null);setDirty(true);setStep(mode==="operations"?4:1);
    } catch(e){setFailure(e instanceof Error?e.message:"Plan preparation failed.");}
    finally{setBusy("");}
  }
  async function runMonth(){
    if(!active||!monthReviewed||!monthRange)return;
    if(plan&&dirty&&!window.confirm("Replace your unsaved planning changes?"))return;
    setBusy("Generating and verifying each week of the month. Keep this page open; a full month may take several minutes.");setFailure("");
    try{
      const out=await generateMonth({data:{year:active.id,month,allowOffSupervision,reviewed:true}});
      setDirty(false);
      await qc.invalidateQueries({queryKey:["schedule-versions"]});
      // Read the single atomic saved version rather than rebuilding any report.
      const d=await readScheduleVersion(out.id);
      acceptPlan(d.snapshot);setRevision(d.master_revision);setPublishedId(d.base_published_id);
      setReview({id:d.id,status:d.status,result:d.result,start:d.horizon_start,end:d.horizon_end});
      setStep(5);setMonthReviewed(false);toast.success("Verified monthly draft saved.");
    }catch(e){setFailure(e instanceof Error?e.message:"Monthly generation failed. Existing schedule unchanged.");}
    finally{setBusy("");}
  }
  async function run() {
    if(!active||!reviewed||!plan||issues.length)return;
    setBusy(plan.planning_mode==="routine"?"Generating the regular timetable. Please keep this page open; this can take about three minutes plus verification.":"Solving the complete schedule…");setFailure("");setApprovePublish(false);
    try {
      const out=await generate({data:{year:active.id,planText:JSON.stringify(plan),revision,publishedId,reviewed}});
      if(!out.id){setFailure(out.message);return;}
      const dates=plan.calendar.map(d=>d.id).sort();
      setReview({id:out.id,status:"draft",result:out.result,start:dates[0],end:dates.at(-1)!});setDirty(false);setStep(5);
      await qc.invalidateQueries({queryKey:["schedule-versions"]});toast.success("Verified draft saved. No live changes.");
    }catch(e){setFailure(e instanceof Error?e.message:"Generation failed; existing timetable unchanged.");}
    finally{setBusy("");}
  }
  async function openVersion(id:string) {
    if(plan&&dirty&&!window.confirm("Discard unsaved planning changes and open this version?"))return;
    setBusy("Loading schedule…");setFailure("");
    try {
      const d=await readScheduleVersion(id);
      acceptPlan(d.snapshot);setRevision(d.master_revision);setPublishedId(d.status==="published"?d.id:d.base_published_id);
      setMonday(teachingDates(d.snapshot)[0]??nextMonday());
      setReview({id:d.id,status:d.status,result:d.result,start:d.horizon_start,end:d.horizon_end});setDirty(false);setStep(5);
      setWarnings(["Saved plan. If school records or the published schedule have changed, prepare from current records."]);
    }catch(e){setFailure(e instanceof Error?e.message:"Could not load version.");}
    finally{setBusy("");}
  }
  async function doPublish() {
    if(!review||review.status!=="draft"||!approvePublish||dirty)return;
    setBusy("Publishing atomically…");setFailure("");
    try {
      await publish({data:{id:review.id}});
      setReview({...review,status:"published"});setApprovePublish(false);setPublishedId(review.id);
      await qc.invalidateQueries();toast.success("Schedule published. Previous version retained in history.");
    }catch(e){setFailure(e instanceof Error?e.message:"Publish failed; existing schedule unchanged.");}
    finally{setBusy("");}
  }
  function lock(a:Assignment) {
    if(!plan?.activities.some(x=>x.id===a.activity)) {setFailure("This assignment no longer matches the edited plan. Regenerate first.");return;}
    edit(p=>{p.locked??=[];if(!p.locked.some(l=>l.activity===a.activity&&l.teacher===a.teacher&&l.date===a.date&&l.start===a.start))p.locked.push({activity:a.activity,teacher:a.teacher,date:a.date,start:a.start});});
    toast.success("Locked for next generation.");
  }
  function lockOff(a:SolveResult["weekly_off"][number]) {
    edit(p=>{p.locked_weekly_off=(p.locked_weekly_off??[]).filter(l=>!(l.teacher===a.teacher&&l.duty_date===a.duty_date));p.locked_weekly_off.push(a);});
    toast.success("Weekly off locked for next generation.");
  }
  async function applyTechnical(){
    if(!active||!plan||!technical.trim())return;
    setBusy("Validating imported plan…");setFailure("");
    try{
      const result=await importPlan({data:{year:active.id,planText:technical,revision,publishedId}});
      acceptPlan(result);setDirty(true);toast.success("Plan imported. Review the forms before generating.");
    }catch(e){setFailure(e instanceof Error?e.message:"Invalid plan.");}
    finally{setBusy("");}
  }
  const dates=plan?teachingDates(plan):[];
  return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-5">
    <header><h1 className="text-3xl font-semibold tracking-tight">Generate schedule</h1><p className="text-muted-foreground mt-1">Generate a recurring timetable, plan monthly or weekly duties, and manage daily substitutions.</p></header>
    {!active&&<Card className="p-4 space-y-2"><h2 className="font-semibold">Set academic year</h2><p className="text-sm text-muted-foreground">Choose the academic year for the imported school records.</p><input className={field} value={yearLabel} placeholder="YYYY-YY" onChange={e=>setYearLabel(e.target.value)}/><Button disabled={!/^\d{4}-\d{2}$/.test(yearLabel)||!!busy} onClick={async()=>{setBusy("Setting academic year…");try{const {supabase}=await import("@/integrations/supabase/client");const {error}=await supabase.from("academic_years").insert({year_label:yearLabel,is_active:true});if(error)throw error;await qc.invalidateQueries({queryKey:["academic_years"]});}catch(e){setFailure(e instanceof Error?e.message:"Could not set academic year.");}finally{setBusy("");}}}>Set academic year</Button></Card>}
    <nav aria-label="Scheduling steps" className="flex flex-wrap gap-2">{steps.map((s,i)=><Button key={s} size="sm" variant={step===i?"default":"outline"} aria-current={step===i?"step":undefined} disabled={!!busy||(i>0&&!plan)||(i===5&&!review)||(plan?.planning_mode==="operations"&&i>=1&&(i<=3||!!plan.operations_month&&i===4))} onClick={()=>{setStep(i);setFailure("");}}>{i+1}. {s}</Button>)}</nav>
    {failure&&<Card role="alert" className="p-4 border-destructive text-sm flex gap-2"><AlertTriangle className="h-5 w-5 shrink-0"/>{failure}</Card>}
    {busy&&<Card className="p-4 text-sm" role="status">{busy}</Card>}
    {step===0&&<div className="space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3"><h2 className="font-semibold text-lg">Regular timetable</h2>
          <p className="text-sm text-muted-foreground">Generate the Monday–Saturday academic, remedial and evening study pattern once. It repeats until you publish a new regular timetable.</p>
          <Button disabled={!active||!!busy} onClick={()=>createPlan("routine")}>Prepare regular timetable</Button>
          {published.data?.result.schedule_kind==="routine"||published.data?.routine?<p className="text-sm text-emerald-600">Regular timetable published.</p>:null}
        </Card>
        <Card id="weekly-duties" className="p-5 space-y-3"><h2 className="font-semibold text-lg">Monthly / weekly duties & offs</h2>
          <p className="text-sm text-muted-foreground">Generate MOD, Sunday duty and earned weekly offs. Lesson timings and subjects stay fixed; qualified cover is allocated if needed.</p>
          <div className="flex gap-2"><Button size="sm" variant={dutyScope==="month"?"default":"outline"} disabled={!!busy} onClick={()=>{setDutyScope("month");setMonthReviewed(false);}}>Monthly</Button><Button size="sm" variant={dutyScope==="week"?"default":"outline"} disabled={!!busy} onClick={()=>setDutyScope("week")}>Single week</Button></div>
          {dutyScope==="month"?<><label className="text-sm">Select month<input className={field+" block mt-1"} type="month" value={month} disabled={!!busy} onChange={e=>{setMonth(e.target.value);setMonthReviewed(false);}}/></label>
          {monthRange&&<p className="text-xs text-muted-foreground">{monthRange.mondays.length} complete duty weeks · {monthRange.start} – {monthRange.end}. Boundary days are included to keep Sunday duties and earned offs together. Already published boundary weeks are reused.</p>}</>:<label className="text-sm">Teaching week starts Monday<input className={field+" block mt-1"} type="date" value={monday} onChange={e=>setMonday(e.target.value)}/></label>}
          {!(published.data?.result.schedule_kind==="routine"||published.data?.routine)&&<p className="text-sm text-amber-700">Publish the regular timetable first to unlock duties and weekly-off cover.</p>}
          <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={allowOffSupervision} onChange={e=>{setAllowOffSupervision(e.target.checked);setMonthReviewed(false);}} disabled={!!busy}/><span>Allow supervised subject revision only when an earned weekly off cannot be covered by a qualified teacher. Practical labs are excluded. Review every such session before publishing.</span></label>
          {dutyScope==="month"?<><label className="flex gap-2 text-sm items-start"><input type="checkbox" checked={monthReviewed} disabled={!!busy} onChange={e=>setMonthReviewed(e.target.checked)}/>Approve fixed regular timetable and monthly duty planning inputs.</label><Button disabled={!active||!!busy||!monthReviewed||!monthRange||!(published.data?.result.schedule_kind==="routine"||published.data?.routine)} onClick={runMonth}>Generate monthly draft</Button></>:<Button disabled={!active||!!busy||!(published.data?.result.schedule_kind==="routine"||published.data?.routine)} onClick={()=>createPlan("operations")}>Prepare weekly duties</Button>}
        </Card>
      </div>
      {active&&published.data?.result.schedule_kind==="operations"&&<SubstitutionPanel key={published.data.id} year={active.id} version={published.data} onDraft={id=>{void qc.invalidateQueries({queryKey:["schedule-versions"]});void openVersion(id);}}/>}
      <Card className="p-5"><label className="text-sm">Version history<select className={field+" block mt-1"} value="" disabled={!!busy} onChange={e=>{if(e.target.value)void openVersion(e.target.value);}}><option value="">Open saved version…</option>{versions.data?.map(v=><option key={v.id} value={v.id}>{v.status} · {v.horizon_start} – {v.horizon_end} · {new Date(v.created_at).toLocaleDateString()}</option>)}</select></label>
      {versions.isError&&<p className="text-sm text-destructive">Version history unavailable. Verify the scheduling migration.</p>}</Card>
    </div>}
    {plan&&step>0&&step<5&&<Card className="p-5 space-y-4">
      <div className="flex justify-between gap-2 flex-wrap text-xs text-muted-foreground"><span>{plan.planning_mode==="routine"?"Monday–Saturday · recurring pattern":dates[0]+" – "+dates.at(-1)+" · "+dates.length+" teaching days"}</span><span>{dirty?"Unsaved setup":"Saved version"}</span></div>
      {step<4&&<fieldset disabled={!!busy} className="space-y-4 min-w-0"><ScheduleSetup plan={plan} edit={edit} teacherNames={teacherNames} classNames={classNames} section={(["staff","classes","activities"] as const)[step-1]}/></fieldset>}
      {step===4&&<>
        <h2 className="font-semibold text-lg">Review before generation</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{[
          ["Class requirements",plan.activities.filter(a=>a.kind==="class").length],
          ["Remedial sessions",(plan.choice_sets??[]).filter(c=>plan.activities.some(a=>a.kind==="remedial"&&c.activities.includes(a.id))).length+plan.activities.filter(a=>a.kind==="remedial"&&a.min_count>0).length],
          ["Evening groups",plan.activities.filter(a=>a.kind==="evening").length],
          ["MOD days",plan.activities.filter(a=>a.kind==="mod").length],
          ["Holiday duty roles",plan.activities.filter(a=>a.kind==="holiday_duty").length],
          ["Locks",(plan.locked?.length??0)+(plan.locked_weekly_off?.length??0)]
        ].map(([name,n])=><div key={name} className="border rounded-md p-3"><div className="text-2xl font-semibold">{n}</div><div className="text-xs text-muted-foreground">{name}</div></div>)}</div>
        {warnings.length>0&&<details className="border rounded-md p-3"><summary className="cursor-pointer text-sm font-medium">Setup notes ({warnings.length})</summary><ul className="text-sm mt-2 list-disc pl-5 space-y-1">{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
        {issues.length>0?<div className="border border-destructive rounded-md p-3 space-y-2"><h3 className="font-semibold text-sm text-destructive">{issues.length} issues to fix</h3>{(["staff","classes","activities"] as const).map(section=>{const xs=issues.filter(x=>x.section===section);return xs.length>0&&<details key={section} open><summary className="cursor-pointer text-sm capitalize">{steps[sectionStep[section]]} ({xs.length})</summary><ul className="list-disc pl-5 text-sm max-h-48 overflow-y-auto">{xs.map(x=><li key={x.message}>{issueText(x)}</li>)}</ul><Button size="sm" variant="outline" className="mt-2" onClick={()=>setStep(sectionStep[section])}>Fix {steps[sectionStep[section]].toLowerCase()}</Button></details>;})}</div>:<p className="flex gap-2 text-sm items-center"><ShieldCheck className="text-emerald-600 h-5 w-5"/>Basic checks passed. The solver will still verify the complete constraints.</p>}
        <p className="text-sm text-muted-foreground">Hard rules: six class periods per teacher per day, at most three consecutive teaching periods, {plan.policy?.demanding_mode==="consecutive"?"at most three consecutive demanding academic periods per student group":"at most three demanding subjects per class per day"}, school recess rules, and at most two compensatory weekly offs per day.</p>
        {plan.planning_mode!=="operations"&&<details className="border rounded-md p-3"><summary className="cursor-pointer font-medium text-sm">Technical options (exceptional plans)</summary>
          <div className="space-y-2 mt-3"><Button variant="outline" size="sm" onClick={()=>{const a=document.createElement("a");const url=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)],{type:"application/json"}));a.href=url;a.download="schedule-plan.json";a.click();URL.revokeObjectURL(url);}}>Export plan JSON</Button>
            <Button variant="outline" size="sm" className="ml-2" onClick={()=>setTechnical(JSON.stringify(plan,null,2))}>Load JSON into editor</Button>
            <label className="block text-xs">Import file<input className="block" type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>1800000){toast.error("Plan too large");return;}setTechnical(await f.text());}}}/></label>
            <textarea aria-label="Technical plan JSON" className="w-full border rounded p-2 font-mono text-xs min-h-48" value={technical} onChange={e=>setTechnical(e.target.value)} spellCheck={false}/><Button size="sm" variant="outline" disabled={!!busy||!technical.trim()} onClick={applyTechnical}>Validate and apply JSON</Button></div>
        </details>}
        <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{plan.planning_mode==="operations"?"I have reviewed the fixed regular timetable and weekly duty requirements.":"I have reviewed grade eligibility, exact subject counts, daily core periods, practical batches and residential activities."}</label>
        <Button disabled={!reviewed||issues.length>0||!!busy||!active} onClick={run}><Wand2 className="h-4 w-4 mr-1"/>Generate verified draft</Button>
      </>}
      <div className="flex justify-between pt-3 border-t"><Button variant="outline" disabled={!!busy} onClick={()=>setStep(n=>plan.planning_mode==="operations"?0:n-1)}><ChevronLeft className="h-4 w-4"/>Back</Button>{step<4&&<Button disabled={!!busy} onClick={()=>setStep(n=>n+1)}>Continue<ChevronRight className="h-4 w-4"/></Button>}</div>
    </Card>}
    {step===5&&review&&<div className="space-y-4"><Card className="p-5 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2"><div><h2 className="font-semibold text-lg flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-600"/>{review.status==="published"?"Published schedule":review.status==="archived"?"Archived schedule":"Verified draft"}</h2><p className="text-sm text-muted-foreground">{review.result.schedule_kind==="routine"?"Regular Monday–Saturday timetable":(review.result.operations_month?review.result.operations_month+" · ":"")+review.start+" – "+review.end} · {review.result.status.toLowerCase()}</p></div><ScheduleDownload result={review.result} start={review.start} end={review.end} status={review.status} yearLabel={active?.year_label}/></div>
      <div className="flex flex-wrap gap-5 text-sm"><span><strong>{review.result.assignments.length}</strong> assignments</span><span><strong>{review.result.weekly_off.length}</strong> weekly offs</span><span><strong>{review.result.assignments.filter(a=>a.kind==="class").reduce((n,a)=>n+a.period_count,0)}</strong> teaching periods</span></div>
      {review.result.assignments.some(a=>a.replaced_teacher&&a.subject&&a.mode==="supervise")&&<div className="rounded border border-amber-500 p-3 text-sm"><strong>{review.result.assignments.filter(a=>a.replaced_teacher&&a.subject&&a.mode==="supervise").length} supervised revision cover sessions.</strong> These are not specialist teaching. Review the Weekly off & cover tab and arrange any missed subject instruction.</div>}
      {review.result.quality&&<div className="border rounded-lg p-4 space-y-3">
        <h3 className="font-semibold">Educational quality checks</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <div><div className="text-muted-foreground">Exact class requirements</div><strong>{review.result.quality.class_requirements}</strong></div>
          <div><div className="text-muted-foreground">Permanent class–subject teachers</div><strong>{review.result.quality.lead_assignments}</strong></div>
          <div><div className="text-muted-foreground">Same-slot daily requirements</div><strong>{review.result.quality.core_daily_requirements}</strong></div>
          {review.result.quality.daily_requirements!==undefined&&<div><div className="text-muted-foreground">Total daily subject requirements</div><strong>{review.result.quality.daily_requirements}</strong></div>}
          <div><div className="text-muted-foreground">Longest demanding run</div><strong>{review.result.quality.max_demanding_run} periods</strong></div>
          <div><div className="text-muted-foreground">Peak demanding periods / day</div><strong>{review.result.quality.max_daily_demanding??"—"}</strong></div>
          <div><div className="text-muted-foreground">Supervised remedial</div><strong>{review.result.quality.supervised_remedial}</strong></div>
          <div><div className="text-muted-foreground">Remedial teaching</div><strong>{review.result.quality.teaching_remedial}</strong></div>
          <div><div className="text-muted-foreground">Approved grade-exception periods</div><strong>{review.result.quality.grade_exceptions}</strong></div>
          <div><div className="text-muted-foreground">Heavy teacher-days</div><strong>{review.result.quality.heavy_teacher_days}</strong></div>
        </div>
        <p className="text-xs text-muted-foreground">Review the remaining grade exceptions and heavy teacher-days. A feasible result passed the hard rules but is not necessarily the best possible result.</p>
      </div>}
      {review.result.schedule_kind==="routine"&&!review.result.quality&&review.status==="draft"&&<p className="text-sm text-destructive">This is an earlier draft. Generate a new regular timetable with educational quality checks before publishing.</p>}
      {dirty&&<p className="text-sm text-destructive">The setup has changed. This report is the last saved result; regenerate before publishing changes.</p>}
      <div className="flex gap-2 flex-wrap">{plan?.planning_mode!=="operations"&&<Button variant="outline" disabled={!!busy} onClick={()=>setStep(4)}>Review / regenerate</Button>}<Button variant="outline" disabled={!!busy} onClick={()=>setStep(0)}>Back to schedule management</Button></div>
      {review.status==="draft"&&<><label className="flex gap-2 text-sm items-start"><input type="checkbox" className="mt-1" disabled={dirty||!!busy} checked={approvePublish} onChange={e=>setApprovePublish(e.target.checked)}/>{review.result.schedule_kind==="routine"?"Approve this regular timetable. Generate weekly duties separately afterward.":"Approve this dated schedule, including duties and any substitutions. The regular timetable remains unchanged."} Previous versions are retained.</label><Button disabled={dirty||!approvePublish||!!busy||(review.result.schedule_kind==="routine"&&!review.result.quality)} onClick={doPublish}>Publish selected draft</Button></>}
    </Card><ScheduleReport result={review.result} onLock={review.status==="draft"&&!busy&&plan?.planning_mode!=="operations"?lock:undefined} onLockOff={review.status==="draft"&&!busy&&plan?.planning_mode!=="operations"?lockOff:undefined}/>
</div>}
  </div>;
}
