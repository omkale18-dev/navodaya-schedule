import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { clock, kindLabels, type Assignment, type Kind, type SolveResult } from "@/lib/schedule-plan";
import { Download } from "lucide-react";
import { downloadBlob } from "@/lib/exporter";
import { toast } from "sonner";
import { ScheduleGrids } from "./ScheduleGrids";
import { orderedAssignments, workloadBuckets, workloadKinds, workloadRows, teacherName, designation, scheduleDayLabel, groupDescription, subjectName, type WorkloadScope } from "@/lib/schedule-views";

type Filter = "all" | Kind | "weekly_off";
const kinds: Filter[] = ["all", "class", "remedial", "evening", "mod", "holiday_duty", "weekly_off"];
const label = (kind: Filter) => kind === "all" ? "All activities" : kind === "weekly_off" ? "Weekly off" : kindLabels[kind];

type ReportProps={ result: SolveResult; onLock?: (a: Assignment) => void; onLockOff?: (a: SolveResult["weekly_off"][number]) => void };
export function ScheduleReport(props:ReportProps) {
  return <ScheduleGrids result={props.result} editable={!!props.onLock||!!props.onLockOff} details={<AssignmentDetails {...props}/>}/>;
}
function AssignmentDetails({ result, onLock, onLockOff }: ReportProps) {
  const [kind, setKind] = useState<Filter>("all");
  const [teacher, setTeacher] = useState("");
  const [date, setDate] = useState("");
  const [group, setGroup] = useState("");
  const dated=result.schedule_kind==="operations";
  const rows=useMemo(()=>dated?result.assignments.filter(a=>a.kind==="mod"||a.kind==="holiday_duty"||!!a.replaced_teacher):result.assignments,[dated,result]);
  const labels = result.teacher_labels ?? {};
  const groups = result.group_labels ?? {};
  const allDays = [...new Set([...rows.map(a => a.date), ...result.weekly_off.map(o => o.date)])].sort();
  const filtered = useMemo(() => orderedAssignments(result,rows.filter(a =>
    (kind === "all" || a.kind === kind) && (!teacher || a.teacher === teacher) &&
    (!date || a.date === date) && (!group || a.groups.includes(group)))), [result, rows, kind, teacher, date, group]);
  const off = result.weekly_off.filter(a => !group && (!teacher || a.teacher === teacher) && (!date || a.date === date));
  const [limit, setLimit] = useState(100);
  const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full";

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      {kinds.filter(k=>result.schedule_kind!=="routine"||!["mod","holiday_duty","weekly_off"].includes(k)).map(k => <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => { setKind(k); setLimit(100); }}>{label(k)}</Button>)}
    </div>
    <div className="flex flex-wrap gap-3">
      <label className="text-xs space-y-1">{result.schedule_kind==="routine"?"Day":"Date"}
        <select className={selectClass + " block"} value={date} onChange={e => setDate(e.target.value)}>
          <option value="">All days</option>{allDays.map(d => <option key={d} value={d}>{scheduleDayLabel(result,d)}</option>)}
        </select>
      </label>
      <label className="text-xs space-y-1">Teacher
        <select className={selectClass + " block"} value={teacher} onChange={e => setTeacher(e.target.value)}>
          <option value="">All teachers</option>{Object.entries(labels).sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="text-xs space-y-1">Student group
        <select className={selectClass + " block"} value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">All groups</option>{Object.entries(groups).sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
    {kind !== "weekly_off" && <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm text-left">
        <thead className="bg-muted text-xs"><tr>{[result.schedule_kind==="routine"?"Day":"Date","Time","Activity","Class / group","Subject","Teacher", ...(onLock ? ["Edit"] : [])].map(h => <th key={h} className="p-3">{h}</th>)}</tr></thead>
        <tbody>
          {filtered.slice(0, limit).map((a, i) => <tr key={a.activity+":"+a.date+":"+a.start+":"+a.teacher+":"+i} className="border-t">
            <td className="p-3 whitespace-nowrap">{scheduleDayLabel(result,a.date)}</td>
            <td className="p-3 whitespace-nowrap">{a.kind === "mod" ? "Daily duty" : clock(a.start)+"–"+clock(a.end)}</td>
            <td className="p-3">{result.activity_labels?.[a.activity] ?? (a.kind === "holiday_duty" ? a.activity.replace("holiday:", "") : kindLabels[a.kind])}</td>
            <td className="p-3">{groupDescription(result,a.groups) || "—"}</td>
            <td className="p-3">{subjectName(result,a) || "—"}</td>
            <td className="p-3">{labels[a.teacher] ?? a.teacher}{a.replaced_teacher&&<div className="text-xs text-muted-foreground">Cover for {labels[a.replaced_teacher]??a.replaced_teacher}</div>}</td>
            {onLock && <td className="p-3"><Button size="sm" variant="outline" onClick={() => onLock(a)}>Lock</Button></td>}
          </tr>)}
          {!filtered.length && <tr><td className="p-6 text-muted-foreground text-center" colSpan={onLock ? 7 : 6}>No matching assignments</td></tr>}
        </tbody>
      </table>
      {filtered.length > limit && <div className="p-3"><Button variant="outline" onClick={() => setLimit(n => n+100)}>Show more ({filtered.length-limit})</Button></div>}
    </Card>}
    {result.schedule_kind!=="routine"&&(kind === "weekly_off" || kind === "all") && <Card className="overflow-x-auto p-4">
      <h3 className="font-semibold mb-2">Compensatory weekly off</h3>
      <table className="w-full text-sm text-left"><thead><tr>{["Teacher","Holiday duty date","Weekly off",...(onLockOff?["Edit"]:[])].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{off.map((a,i) => <tr key={i} className="border-t"><td className="p-2">{labels[a.teacher] ?? a.teacher}</td><td className="p-2">{a.duty_date}</td><td className="p-2">{a.date}</td>{onLockOff&&<td className="p-2"><Button size="sm" variant="outline" onClick={()=>onLockOff(a)}>Lock off</Button></td>}</tr>)}
          {!off.length && <tr><td colSpan={onLockOff?4:3} className="p-3 text-muted-foreground">No matching weekly offs</td></tr>}</tbody>
      </table>
    </Card>}
  </div>;
}

export function ScheduleWorkload({ result }: { result: SolveResult }) {
  const [scope,setScope]=useState<WorkloadScope>(result.operations_month?"month":"horizon");
  const [bucket,setBucket]=useState(result.operations_month??"horizon");
  const [search,setSearch]=useState("");
  const buckets=useMemo(()=>workloadBuckets(result,scope),[result,scope]);
  const selected=buckets.some(b=>b.id===bucket)?bucket:buckets[0]?.id??"";
  const allRows=useMemo(()=>workloadRows(result,scope,selected),[result,scope,selected]);
  const rows=allRows.filter(row=>teacherName(result,row.id).toLowerCase().includes(search.toLowerCase()));
  const labels=["Class periods","Remedial sessions","Evening sessions","MOD duties","Holiday duties","Weekly offs"];
  return <div className="space-y-3"><Card className="p-4 space-y-3">
      <div className="flex items-center flex-wrap gap-2">{(["horizon","week","month"] as const).filter(k=>result.schedule_kind!=="routine"||k==="horizon").map(k=><Button size="sm" key={k} variant={scope===k?"default":"outline"} onClick={()=>{setScope(k);setBucket("");}}>{k==="horizon"?(result.schedule_kind==="routine"?"Regular week":"Planning horizon"):k==="week"?"Weekly":"Monthly"}</Button>)}
      {scope!=="horizon"&&<select aria-label="Workload reporting period" className="h-9 rounded border bg-background px-2 text-sm" value={selected} onChange={e=>setBucket(e.target.value)}>{buckets.map(b=><option value={b.id} key={b.id}>{b.label}</option>)}</select>}
      <input className="h-9 rounded border bg-background px-2 text-sm ml-auto" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search teacher" aria-label="Search teacher workload"/></div>
      <p className="text-xs text-muted-foreground">{result.schedule_kind==="routine"?"Counts describe one repeating teaching week, not actual dated attendance.":"Counts cover only the dates in this saved version."} Class periods count combined lessons once per teacher; other activities count sessions or duties, not equivalent teaching periods. Assigned minutes combine actual activity durations (excluding all-day MOD designation); peak daily minutes highlights heavy days.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">{workloadKinds.map((k,i)=><div key={k} className="border rounded-md p-3"><div className="text-lg tabular-nums font-semibold">{allRows.reduce((n,row)=>n+row.counts[k],0)}</div><div className="text-xs text-muted-foreground">{labels[i]}</div></div>)}</div>
    </Card>
    <Card className="overflow-x-auto p-0"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Teacher",...labels,"Assigned minutes","Peak daily minutes"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id} className="border-t"><td className="p-3"><div className="font-medium">{teacherName(result,row.id)}</div>{designation(result,row.id)&&<div className="text-xs text-muted-foreground">{designation(result,row.id)}</div>}</td>
        {workloadKinds.map(k=><td key={k} className="p-3 tabular-nums">{row.counts[k]}</td>)}<td className="p-3 tabular-nums">{row.assignedMinutes}</td><td className="p-3 tabular-nums">{row.peakDailyMinutes}</td></tr>)}
        {!rows.length&&<tr><td colSpan={9} className="p-3 text-center text-muted-foreground">No matching teachers.</td></tr>}</tbody>
    </table></Card></div>;
}
export function ScheduleDownload({ result, start, end, status, yearLabel }: { result: SolveResult; start: string; end: string; status: string; yearLabel?: string }) {
  const [busy,setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const {buildScheduleWorkbook}=await import("@/lib/schedule-export");
      const workbook=buildScheduleWorkbook(result,{start,end,status,yearLabel,recurring:result.schedule_kind==="routine"});
      const bytes=await workbook.xlsx.writeBuffer();
      downloadBlob(new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),result.schedule_kind==="routine"?`JNV-regular-timetable-${status}.xlsx`:result.schedule_kind==="operations"?`JNV-duties-${status}-${result.operations_month??start}.xlsx`:`JNV-${status}-${start}-${end}.xlsx`);
      toast.success("Workbook downloaded");
    }catch(e){toast.error(e instanceof Error?e.message:"Export failed");}
    finally{setBusy(false);}
  }
  return <Button disabled={busy} onClick={download}><Download className="h-4 w-4 mr-1"/>{busy?"Preparing workbook…":result.schedule_kind==="operations"?"Download duty Excel":result.schedule_kind==="routine"?"Download regular Excel":"Download Excel"}</Button>;
}
