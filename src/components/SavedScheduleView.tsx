import { useState } from "react";
import { Link, useRouteContext } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { academicYearsQuery, publishedScheduleQuery, readScheduleVersion, scheduleVersionsQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ScheduleDownload, ScheduleReport, ScheduleWorkload } from "./ScheduleReport";

export function SavedScheduleView({ mode, initialVersion }: { mode:"timetable"|"workload"; initialVersion?:string }) {
  const {access}=useRouteContext({from:"__root__"});
  const admin=access?.role==="admin";
  const {data:years}=useSuspenseQuery(academicYearsQuery);
  const year=years.find(y=>y.is_active);
  const published=useQuery(publishedScheduleQuery(year?.id??null));
  const versions=useQuery({...scheduleVersionsQuery(year?.id??null),enabled:!!year&&admin});
  const [selected,setSelected]=useState(initialVersion??"");
  const v=published.data;
  const drafts=admin?(versions.data??[]).filter(x=>x.id!==v?.id&&x.id!==v?.routine?.id):[];
  const options=[
    ...(v?.routine?[{id:v.routine.id,label:"Published regular timetable"}]:[]),
    ...(v&&(mode==="workload"||v.result.schedule_kind!=="operations")?[{id:v.id,label:v.result.schedule_kind==="operations"?"Published dated plan · "+v.horizon_start+" – "+v.horizon_end:"Published regular timetable"}]:[]),
    ...drafts.map(d=>({id:d.id,label:d.status+" · "+d.horizon_start+" – "+d.horizon_end+" · "+new Date(d.created_at).toLocaleString()})),
  ];
  const id=options.some(x=>x.id===selected)?selected:options[0]?.id??"";
  const draft=useQuery({queryKey:["schedule-version",id],queryFn:()=>readScheduleVersion(id),enabled:admin&&drafts.some(d=>d.id===id)});
  const record=id===v?.id?v:id===v?.routine?.id?v.routine:draft.data?.id===id?draft.data:undefined;
  const status: string=record&&"status" in record&&typeof record.status==="string"?record.status:"published";
  return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-4">
    <header><h1 className="text-3xl font-semibold">{mode==="timetable"?"Timetable":"Workload & reports"}</h1>
      <p className="text-muted-foreground">{mode==="timetable"?"Class, teacher and day-wise schedules.":"Actual assignments, teaching load and Excel reports from the selected saved schedule."}</p></header>
    {year&&published.isPending&&<p>Loading schedules…</p>}
    {published.isError&&<Card className="p-4 text-destructive">Could not load schedules. Check the connection; no legacy data is shown.</Card>}
    {admin&&versions.isError&&<p className="text-sm text-destructive">Draft history could not be loaded.</p>}
    {!!options.length&&<Card className="p-4 flex flex-wrap items-end gap-3 justify-between"><label className="text-sm">Schedule version
      <select className="block mt-1 p-2 border rounded-md bg-background max-w-full" value={id} onChange={e=>setSelected(e.target.value)}>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select>
      </label>{record&&(mode==="workload"||record.result.schedule_kind==="routine")&&<ScheduleDownload result={record.result} start={record.horizon_start} end={record.horizon_end} status={status} yearLabel={year?.year_label}/>}</Card>}
    {draft.isError&&draft.isEnabled&&<p className="text-destructive">Could not open the selected draft.</p>}
    {record?<><div className="flex flex-wrap gap-3 items-center text-sm"><span className="font-medium">{record.result.schedule_kind==="routine"?"Recurring Monday–Saturday":record.horizon_start+" – "+record.horizon_end}</span><span className="border rounded px-2 py-1 uppercase text-xs">{status}</span>{status==="draft"&&<span className="text-amber-700">Admin preview only. Not published for staff.</span>}</div>
      {mode==="timetable"?(record.result.schedule_kind==="operations"?<Card className="p-4">Dated operations are reviewed in <Link to="/operations" className="underline">Duties & cover</Link> or Generate history.</Card>:<ScheduleReport key={record.id} result={record.result}/>):<ScheduleWorkload key={record.id} result={record.result}/>}</>:
      !published.isError&&(!year||(!published.isPending&&(!admin||!versions.isPending)))&&<Card className="p-6 space-y-3"><h2 className="font-semibold">{id?"Opening schedule…":"No saved schedule available"}</h2>{!id&&<p className="text-muted-foreground">{admin?"Import the school records, then generate and save a verified draft.":"Ask the administrator to publish a timetable."}</p>}{admin&&!id&&<Button asChild><Link to="/generate">Generate timetable</Link></Button>}</Card>}
  </div>;
}
