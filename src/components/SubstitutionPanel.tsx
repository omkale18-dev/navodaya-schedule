import {useState} from "react";
import {useServerFn} from "@tanstack/react-start";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {suggestSubstitutes,saveSubstitutionDraft} from "@/lib/scheduling.functions";
import {assignmentKey} from "@/lib/recurring-schedule";
import type {PublishedSchedule} from "@/lib/schedule-plan";
import {groupDescription,subjectName,teacherName,timeLabel} from "@/lib/schedule-views";

const field="block w-full rounded-md border border-input bg-background px-2 py-2 text-sm";
export function SubstitutionPanel({year,version,onDraft}:{year:string;version:PublishedSchedule;onDraft:(id:string)=>void}){
  const run=useServerFn(suggestSubstitutes),save=useServerFn(saveSubstitutionDraft);
  const r=version.result,regular=r.assignments.filter(a=>["class","remedial","evening"].includes(a.kind));
  const [teacher,setTeacher]=useState(""),[date,setDate]=useState(""),[index,setIndex]=useState("");
  const [candidates,setCandidates]=useState<Awaited<ReturnType<typeof run>>|null>(null);
  const [replacement,setReplacement]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const staff=[...new Set(regular.flatMap(a=>[a.teacher,...(a.replaced_teacher?[a.replaced_teacher]:[])]))].sort((a,b)=>teacherName(r,a).localeCompare(teacherName(r,b)));
  const dates=[...new Set(regular.filter(a=>(a.teacher===teacher||a.replaced_teacher===teacher)).map(a=>a.date))].sort();
  const lessons=regular.filter(a=>(a.teacher===teacher||a.replaced_teacher===teacher)&&a.date===date),selected=index===""?undefined:lessons[Number(index)];
  const reset=()=>{setCandidates(null);setReplacement("");setError("");};
  async function find(){
    if(!selected)return;
    reset();setBusy(true);
    try{setCandidates(await run({data:{year,version:version.id,key:assignmentKey(selected)}}));}
    catch(e){setError(e instanceof Error?e.message:"Could not find replacements");}finally{setBusy(false);}
  }
  async function confirm(){
    if(!selected||!replacement)return;
    setBusy(true);setError("");
    try{const out=await save({data:{year,version:version.id,key:assignmentKey(selected),replacement}});onDraft(out.id);}
    catch(e){setError(e instanceof Error?e.message:"Could not save substitution");}finally{setBusy(false);}
  }
  return <Card className="p-5 space-y-3"><h2 className="font-semibold text-lg">Teacher substitution</h2>
    <p className="text-sm text-muted-foreground">Choose an absent or weekly-off teacher and one lesson. Existing cover teachers are shown; you can change them if needed. The original timetable stays unchanged; the substitute applies only to the selected dated session.</p>
    <div className="grid sm:grid-cols-3 gap-3">
      <label className="text-sm">Teacher<select className={field} value={teacher} disabled={busy} onChange={e=>{setTeacher(e.target.value);setDate("");setIndex("");reset();}}><option value="">Select teacher</option>{staff.map(id=><option key={id} value={id}>{teacherName(r,id)}</option>)}</select></label>
      <label className="text-sm">Date<select className={field} value={date} disabled={busy||!teacher} onChange={e=>{setDate(e.target.value);setIndex("");reset();}}><option value="">Select date</option>{dates.map(d=><option key={d}>{d}</option>)}</select></label>
      <label className="text-sm">Period / session<select className={field} value={index} disabled={busy||!date} onChange={e=>{setIndex(e.target.value);reset();}}><option value="">Select session</option>{lessons.map((a,i)=><option key={i} value={i}>{timeLabel(a)} · {groupDescription(r,a.groups)} · {subjectName(r,a)||a.kind}{a.replaced_teacher?" · currently covered by "+teacherName(r,a.teacher):""}</option>)}</select></label>
    </div>
    <Button disabled={!selected||busy} onClick={find}>Find free eligible teachers</Button>
    {candidates&&<div className="space-y-2">{!candidates.length?<p className="text-sm text-destructive">No eligible free teacher for this session without violating workload or duty rules.</p>:<>
      <label className="text-sm">Replacement<select className={field} disabled={busy} value={replacement} onChange={e=>setReplacement(e.target.value)}><option value="">Choose replacement</option>{candidates.map(c=><option key={c.teacher} value={c.teacher}>{teacherName(r,c.teacher)} · {c.dailyClassPeriods} class periods scheduled today{selected?.subject&&c.mode==="supervise"?" · supervised revision only":""}</option>)}</select></label>
      <Button disabled={!replacement||busy} onClick={confirm}>Review substitution draft</Button></>}</div>}
    {busy&&<p className="text-sm">Checking schedule…</p>}{error&&<p className="text-sm text-destructive">{error}</p>}
  </Card>;
}
