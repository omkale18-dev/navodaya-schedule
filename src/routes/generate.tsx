import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Wand2, ShieldCheck, AlertTriangle } from "lucide-react";
import { academicYearsQuery, teachersQuery, subjectsQuery, classesQuery, scheduleVersionsQuery,
  readScheduleVersion } from "@/lib/queries";
import { prepareSchedulePlan, generateScheduleDraft, publishScheduleDraft } from "@/lib/scheduling.functions";
import { nextMonday, type Plan, type Kind, type Assignment, type SolveResult } from "@/lib/schedule-plan";
import { ScheduleReport, ScheduleWorkload, ScheduleDownload } from "@/components/ScheduleReport";

export const Route = createFileRoute("/generate")({
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(academicYearsQuery), context.queryClient.ensureQueryData(teachersQuery), context.queryClient.ensureQueryData(subjectsQuery), context.queryClient.ensureQueryData(classesQuery)]);
  },
  component: GeneratePage,
});

const inputClass = "rounded-md border border-input bg-background h-9 px-2 text-sm";
const roleNames = [["remedial","Remedial"],["evening","Evening"],["mod","MOD"],["holiday_duty","Holiday duty"]] as const;
type Review = { id: string; status: string; result: SolveResult; start: string; end: string };
function GeneratePage() {
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const { data: classes } = useSuspenseQuery(classesQuery);
  const active = years.find(y => y.is_active);
  const versions = useQuery(scheduleVersionsQuery(active?.id ?? null));
  const qc = useQueryClient();
  const prepare = useServerFn(prepareSchedulePlan);
  const generate = useServerFn(generateScheduleDraft);
  const publish = useServerFn(publishScheduleDraft);
  const [monday,setMonday] = useState(nextMonday);
  const [text,setText] = useState("");
  const [revision,setRevision] = useState("");
  const [publishedId,setPublishedId] = useState<string | null>(null);
  const [warnings,setWarnings] = useState<string[]>([]);
  const [reviewed,setReviewed] = useState(false);
  const [busy,setBusy] = useState("");
  const [review,setReview] = useState<Review | null>(null);
  const [failure,setFailure] = useState("");
  const [filterClass,setFilterClass] = useState("");
  const [showTeachers,setShowTeachers] = useState(false);
  const [approvePublish,setApprovePublish] = useState(false);
  let plan: Plan | null = null;
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.teachers) && Array.isArray(parsed?.activities) && Array.isArray(parsed?.groups) && Array.isArray(parsed?.calendar)) plan = parsed;
  } catch { /* Advanced JSON may be temporarily invalid while editing. */ }

  const usePlan = (p: Plan) => {setText(JSON.stringify(p,null,2));setReviewed(false);};
  const edit = (fn: (p: Plan) => void) => {
    if (!plan) return;
    const next = structuredClone(plan); fn(next); usePlan(next);
  };
  async function createPlan() {
    if (!active) return;
    setBusy("Preparing plan…"); setFailure(""); setReview(null); setApprovePublish(false);
    try {
      const out = await prepare({data:{year:active.id,monday}});
      usePlan(out.plan); setRevision(out.revision); setPublishedId(out.publishedId); setWarnings(out.warnings);
    } catch (e) {setFailure(e instanceof Error ? e.message : "Plan preparation failed");}
    finally {setBusy("");}
  }
  async function run() {
    if (!active || !reviewed || !plan) return;
    setBusy("Solving all schedule modules…");setFailure("");setReview(null);setApprovePublish(false);
    try {
      const out = await generate({data:{year:active.id,planText:text,revision,publishedId,reviewed}});
      if (!out.id) {setFailure(out.message);return;}
      const dates = plan.calendar.map(d=>d.id).sort();
      setReview({id:out.id,status:"draft",result:out.result,start:dates[0],end:dates[dates.length-1]});
      await qc.invalidateQueries({queryKey:["schedule-versions"]});
      toast.success("Verified draft saved. No live changes.");
    } catch(e) {setFailure(e instanceof Error ? e.message : "Generation failed; existing timetable unchanged.");}
    finally {setBusy("");}
  }
  async function openVersion(id: string) {
    setBusy("Loading schedule…");setFailure("");setApprovePublish(false);
    try {
      const d = await readScheduleVersion(id);
      usePlan(d.snapshot);setRevision(d.master_revision);setPublishedId(d.status==="published"?d.id:d.base_published_id);
      setReview({id:d.id,status:d.status,result:d.result,start:d.horizon_start,end:d.horizon_end});
      setWarnings(["This is a saved plan. If school data or the published schedule changed, prepare a fresh plan."]);
    } catch(e) {setFailure(e instanceof Error ? e.message : "Could not load version");}
    finally {setBusy("");}
  }
  async function doPublish() {
    if (!review || review.status !== "draft" || !approvePublish) return;
    setBusy("Publishing atomically…");setFailure("");
    try {
      await publish({data:{id:review.id}});
      setReview({...review,status:"published"});setApprovePublish(false);
      setPublishedId(review.id);
      await qc.invalidateQueries();
      toast.success("Schedule published. Previous version retained in history.");
    } catch(e) {setFailure(e instanceof Error ? e.message : "Publish failed; existing schedule unchanged.");}
    finally {setBusy("");}
  }
  function lock(a: Assignment) {
    edit(p => {
      p.locked ??= [];
      if (!p.locked.some(l => l.activity===a.activity && l.teacher===a.teacher && l.date===a.date && l.start===a.start))
        p.locked.push({activity:a.activity,teacher:a.teacher,date:a.date,start:a.start});
    });
    toast.success("Locked for the next generation. Published data not edited.");
  }
  const teacherMap = new Map(teachers.map(t=>[t.id,t]));
  const subjectMap = new Map(subjects.map(s=>[s.id,s.name]));

  return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-5">
    <header>
      <h1 className="text-3xl font-semibold tracking-tight">Generate Schedule</h1>
      <p className="text-muted-foreground mt-1">Create a verified draft, review all activities, then publish.</p>
    </header>
    {!active && <Card className="p-4 text-destructive">No active academic year is configured.</Card>}
    {failure && <Card role="alert" className="p-4 border-destructive text-sm flex gap-2"><AlertTriangle className="h-5 w-5 shrink-0"/>{failure}</Card>}
    <Card className="p-5 space-y-3">
      <div className="flex items-end gap-3 flex-wrap">
        <label className="text-sm">Teaching week starts Monday<input className={inputClass+" block mt-1"} type="date" value={monday} onChange={e=>setMonday(e.target.value)}/></label>
        <Button disabled={!active||!!busy} onClick={createPlan}>Prepare from school data</Button>
        <label className="text-sm ml-auto">Version history<select className={inputClass+" block mt-1"} value="" disabled={!!busy} onChange={e=>{if(e.target.value)void openVersion(e.target.value);}}>
          <option value="">Open saved version…</option>{versions.data?.map(v=><option key={v.id} value={v.id}>{v.status} · {v.horizon_start} – {v.horizon_end} · {new Date(v.created_at).toLocaleDateString()}</option>)}
        </select></label>
      </div>
      {versions.isError && <p className="text-sm text-destructive">Version history unavailable. Verify the scheduling migration.</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">{busy}</p>}
    </Card>
    {text && <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2"><h2 className="font-semibold">Review planning inputs</h2><span className="text-sm text-muted-foreground">{plan?.activities.length ?? 0} activity requirements</span></div>
      {warnings.length>0 && <ul className="text-sm bg-muted rounded-md p-3 space-y-1 list-disc pl-7">{warnings.map(w=><li key={w}>{w}</li>)}</ul>}
      {plan && <>
        <div className="flex gap-3 flex-wrap text-sm">
          <label className="text-xs">Student class<select className={inputClass+" block mt-1"} value={filterClass} onChange={e=>setFilterClass(e.target.value)}><option value="">Choose class to review periods</option>{classes.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
          <Button variant="outline" size="sm" onClick={()=>setShowTeachers(v=>!v)}>{showTeachers?"Hide":"Review"} staff eligibility</Button>
          <div className="self-center text-xs text-muted-foreground">{plan.locked?.length ?? 0} locked assignments</div>
        </div>
        {filterClass && <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="bg-muted text-left">{["Subject","Minimum","Target","Maximum"].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
          <tbody>{plan.activities.map((a,i)=>({a,i})).filter(({a})=>a.kind==="class"&&a.groups?.some(id=>plan!.groups.find(g=>g.id===id)?.class_id===filterClass)).map(({a,i})=><tr className="border-t" key={a.id}>
            <td className="p-2">{subjectMap.get(a.subject??"")??a.subject}</td>
            {(["min_count","target_count","max_count"] as const).map(key=><td key={key} className="p-2"><input aria-label={key} className={inputClass+" w-20"} type="number" min={0} value={a[key]??a.min_count}
              onChange={e=>edit(p=>{p.activities[i][key]=Number(e.target.value);})}/></td>)}
          </tr>)}</tbody>
        </table></div>}
        {showTeachers && <div className="overflow-x-auto max-h-[420px]"><table className="w-full text-sm"><thead className="sticky top-0 bg-muted"><tr className="text-left">{["Teacher","Gender",...roleNames.map(r=>r[1]),"Class cap","Remedial cap","Evening cap"].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
          <tbody>{plan.teachers.map((t,i)=><tr className="border-t" key={t.id}>
            <td className="p-2">{teacherMap.get(t.id)?.code} — {teacherMap.get(t.id)?.full_name}</td>
            <td className="p-2"><select className={inputClass} value={t.gender??""} onChange={e=>edit(p=>{p.teachers[i].gender=(e.target.value||undefined) as typeof t.gender;})}>
              <option value="">Unconfirmed</option><option value="male">Male</option><option value="female">Female</option></select></td>
            {roleNames.map(([k])=><td key={k} className="p-2"><input type="checkbox" aria-label={k+" "+t.id} disabled={!t.active} checked={t.roles.includes(k)} onChange={e=>edit(p=>{const roles=p.teachers[i].roles;p.teachers[i].roles=e.target.checked?[...new Set<Kind>([...roles,k])]:roles.filter(r=>r!==k);})}/></td>)}
            {(["max_main_weekly","max_remedial_weekly","max_evening_weekly"] as const).map(key=><td key={key} className="p-2"><input aria-label={key+" "+t.id} className={inputClass+" w-20"} type="number" min={0} value={t[key]??""}
              onChange={e=>edit(p=>{p.teachers[i][key]=e.target.value===""?undefined:Number(e.target.value);})}/></td>)}
          </tr>)}</tbody>
        </table></div>}
      </>}
      <details className="border rounded-md p-3">
        <summary className="cursor-pointer text-sm font-medium">Advanced plan data (groups, practicals, calendar, eligibility and locks)</summary>
        <p className="text-xs text-muted-foreground mt-2">Edit or import the reviewed JSON. Use class and teacher IDs from the current school directory; unresolved parallel allocations must be configured explicitly.</p>
        <div className="flex flex-wrap gap-3 my-3">
          <Button variant="outline" size="sm" onClick={()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"application/json"}));a.download="schedule-plan.json";a.click();URL.revokeObjectURL(a.href);}}>Save plan JSON</Button>
          <label className="text-xs">Import edited plan<input className="block" type="file" accept=".json,application/json" onChange={async e=>{const file=e.target.files?.[0];if(file){if(file.size>1800000){toast.error("Plan too large");return;}setText(await file.text());setReviewed(false);}}}/></label>
        </div>
        <textarea className="w-full rounded-md border bg-background p-3 font-mono text-xs min-h-64" value={text} onChange={e=>{setText(e.target.value);setReviewed(false);}} spellCheck={false}/>
        {!plan&&<p className="text-destructive text-xs">Invalid or incomplete planning JSON.</p>}
      </details>
      <label className="flex gap-2 text-sm items-start"><input className="mt-1" type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>
        I have reviewed the curriculum bounds, student groups, timings and staff eligibility.</label>
      <Button disabled={!plan||!reviewed||!active||!!busy} onClick={run}><Wand2 className="h-4 w-4 mr-1"/>Generate verified draft</Button>
    </Card>}
    {review&&<div className="space-y-4">
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-600"/>{review.status==="published"?"Published schedule":review.status==="archived"?"Archived schedule":"Verified draft"}</h2><p className="text-sm text-muted-foreground">{review.start} – {review.end} · {review.result.status.toLowerCase()}</p></div><ScheduleDownload result={review.result} start={review.start} end={review.end}/></div>
        <div className="flex flex-wrap gap-5 text-sm"><span><strong>{review.result.assignments.length}</strong> assignments</span><span><strong>{review.result.weekly_off.length}</strong> weekly offs</span><span><strong>{review.result.assignments.filter(a=>a.kind==="class").reduce((n,a)=>n+a.period_count,0)}</strong> teaching periods (combined groups counted once)</span></div>
        {review.status==="draft"&&<><label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={approvePublish} onChange={e=>setApprovePublish(e.target.checked)}/>Approve this entire dated schedule as the active published version. The previous version will be archived, not deleted.</label>
          <Button disabled={!approvePublish||!!busy} onClick={doPublish}>Publish selected draft</Button></>}
      </Card>
      <ScheduleReport result={review.result} onLock={review.status==="draft"?lock:undefined}/>
      <h2 className="font-semibold">Workload for the planning horizon</h2><ScheduleWorkload result={review.result}/>
    </div>}
  </div>;
}
