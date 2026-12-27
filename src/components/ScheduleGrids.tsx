import { useMemo, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { SolveResult } from "@/lib/schedule-plan";
import { assignmentLabel, buildGrid, combinedDuties, scheduleDayLabel, groupDescription, reportClasses,
  reportDates, teacherIds, teacherName, teachingDates, timeLabel, type ReportScope } from "@/lib/schedule-views";

const field="block h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full";
type Mode = ReportScope|"duties"|"details";
const modes: {id:Mode;label:string}[]=[{id:"class",label:"Class-wise"},{id:"teacher",label:"Teacher-wise"},{id:"day",label:"Day-wise"},{id:"duties",label:"Combined duties"},{id:"details",label:"Activity details"}];

export function ScheduleGrids({result,details,editable}: {result:SolveResult;details:ReactNode;editable?:boolean}) {
  const [mode,setMode]=useState<Mode>("class");
  const classes=useMemo(()=>reportClasses(result),[result]);
  const teachers=useMemo(()=>teacherIds(result),[result]);
  const dates=useMemo(()=>reportDates(result),[result]);
  const [classId,setClass]=useState(classes[0]?.id??"");
  const [teacherId,setTeacher]=useState(teachers[0]??"");
  const [date,setDate]=useState(teachingDates(result)[0]??dates[0]??"");
  const cid=classes.some(c=>c.id===classId)?classId:classes[0]?.id??"";
  const tid=teachers.includes(teacherId)?teacherId:teachers[0]??"";
  const day=dates.includes(date)?date:dates[0]??"";
  const grid=useMemo(()=>mode==="class"||mode==="teacher"||mode==="day"?buildGrid(result,mode,mode==="class"?cid:mode==="teacher"?tid:day):null,[result,mode,cid,tid,day]);
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2" aria-label="Report views">{modes.filter(m=>result.schedule_kind!=="routine"||m.id!=="duties").map(m=><Button key={m.id} size="sm" variant={mode===m.id?"default":"outline"} aria-pressed={mode===m.id} onClick={()=>setMode(m.id)}>{m.id==="details"&&editable?"Activity details & locks":m.label}</Button>)}</div>
    {mode==="details"&&details}
    {mode==="duties"&&<Card className="overflow-x-auto p-0"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Date","MOD","Holiday group duty","Evening study","Weekly off"].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{combinedDuties(result).map(d=><tr key={d.date} className="border-t align-top">
      <th className="p-3 whitespace-nowrap font-medium">{scheduleDayLabel(result,d.date)}</th>
      <td className="p-3">{d.mod.map(a=>teacherName(result,a.teacher)).join(", ")||(d.holiday.length?"Group MOD":"—")}</td>
      <td className="p-3 min-w-48 space-y-2">{d.holiday.length?d.holiday.map(a=><div key={a.activity+":"+a.teacher}><div className="font-medium">{assignmentLabel(result,a)}</div><div className="text-xs text-muted-foreground">{timeLabel(a)} · {teacherName(result,a.teacher)}</div></div>):"—"}</td>
      <td className="p-3 min-w-56 space-y-2">{d.evening.length?d.evening.map(a=><div key={a.activity+":"+a.teacher}><div className="font-medium">{groupDescription(result,a.groups)}</div><div className="text-xs text-muted-foreground">{timeLabel(a)} · {teacherName(result,a.teacher)}</div></div>):"—"}</td>
      <td className="p-3 min-w-40 space-y-2">{d.off.length?d.off.map(o=><div key={o.teacher+":"+o.duty_date}>{teacherName(result,o.teacher)}<div className="text-muted-foreground text-xs">Duty: {o.duty_date}</div></div>):"—"}</td>
    </tr>)}</tbody></table></Card>}
    {grid&&<Card className="p-4 space-y-3">
      <div className="flex flex-wrap gap-3 items-end justify-between">
        {mode==="class"&&<label className="text-xs font-medium space-y-1">{result.report_metadata?"Class":"Student group"}<select className={field} value={cid} onChange={e=>setClass(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {mode==="teacher"&&<label className="text-xs font-medium space-y-1">Teacher<select className={field} value={tid} onChange={e=>setTeacher(e.target.value)}>{teachers.map(t=><option key={t} value={t}>{teacherName(result,t)}</option>)}</select></label>}
        {mode==="day"&&<label className="text-xs font-medium space-y-1">{result.schedule_kind==="routine"?"Day":"Date"}<select className={field} value={day} onChange={e=>setDate(e.target.value)}>{dates.map(d=><option key={d} value={d}>{scheduleDayLabel(result,d)}</option>)}</select></label>}
        <span className="text-xs text-muted-foreground">{mode==="class"?"Subject (teacher code)":"Group / subject"} · Blank cells have no displayed assignment</span>
      </div>
      {grid.note&&<p className="text-xs text-muted-foreground">{grid.note}</p>}
      {editable&&<p className="text-xs text-muted-foreground">To keep a particular assignment or weekly off during regeneration, use Activity details & locks.</p>}
      <div className="overflow-x-auto rounded border">
        <table className="text-xs w-full border-collapse"><thead><tr className="bg-muted">
          <th scope="col" className="sticky left-0 z-10 bg-muted border-r text-left px-3 py-3 min-w-32">{grid.rowLabel}</th>
          {grid.columns.map(c=><th key={c.key} scope="col" className={"border-r px-2 py-3 font-semibold whitespace-pre-line "+(c.gap?"bg-muted text-muted-foreground min-w-20":"min-w-28")}>{c.label}</th>)}
        </tr></thead><tbody>
          {grid.rows.map(row=><tr key={row.key} className="border-t align-top">
            <th scope="row" className="sticky left-0 z-10 bg-background px-3 py-3 border-r text-left font-medium">{row.label}{row.detail&&<div className="font-normal text-muted-foreground mt-1">{row.detail}</div>}</th>
            {row.cells.map((cell,i)=><td key={grid.columns[i].key} className={"border-r px-2 py-2 whitespace-pre-line text-center "+(grid.columns[i].gap?"bg-muted/60":cell?"bg-primary/5":"text-muted-foreground")}>{cell|| (grid.columns[i].gap?"":"—")}</td>)}
          </tr>)}
          {!grid.rows.length&&<tr><td colSpan={grid.columns.length+1} className="p-4 text-muted-foreground text-center">No scheduled dates.</td></tr>}
        </tbody></table>
      </div>
    </Card>}
  </div>;
}
