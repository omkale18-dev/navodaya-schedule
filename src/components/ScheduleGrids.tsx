import { useMemo, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { CoverRegister } from "./CoverRegister";
import { Button } from "@/components/ui/button";
import type { SolveResult } from "@/lib/schedule-plan";
import { assignmentLabel, buildGrid, combinedDuties, scheduleDayLabel, groupDescription, reportClasses,
  reportDates, reportingWeeks, sessionGrid, teacherIds, teacherName, teachingDates, timeLabel, subjectName, type ReportScope } from "@/lib/schedule-views";

const subjectTones=["#e3eddf","#e5ecf5","#f0e8d8","#eee3ec","#e1eeeb","#f1e3df","#e8e5f1"];
function lessonTone(cell:string,mode:Mode){
  // Colours are only a reading aid. Mixed lessons retain a neutral background.
  if(!cell || cell.includes("\n\n"))return undefined;
  const label=(mode==="class"?cell.split(" (")[0]:cell.split("\n")[1]?.split(" (")[0])?.trim();
  if(!label)return undefined;
  let hash=0;for(const char of label.toLowerCase())hash=(hash*31+char.charCodeAt(0))>>>0;
  return subjectTones[hash%subjectTones.length];
}
const field="block h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full";
type Mode = ReportScope|"remedial"|"evening"|"duties"|"cover"|"details";
const modes: {id:Mode;label:string}[]=[{id:"class",label:"Class-wise"},{id:"teacher",label:"Teacher-wise"},{id:"day",label:"Day-wise"},{id:"remedial",label:"Remedial"},{id:"evening",label:"Evening study"},{id:"duties",label:"Combined duties"},{id:"cover",label:"Weekly off & cover"},{id:"details",label:"Activity details"}];

export function ScheduleGrids({result,details,editable}: {result:SolveResult;details:ReactNode;editable?:boolean}) {
  const dated=result.schedule_kind==="operations";
  const available=modes.filter(m=>dated?["duties","cover","details"].includes(m.id):result.schedule_kind==="routine"? !["duties","cover"].includes(m.id):true);
  const [selectedMode,setMode]=useState<Mode>(dated?"duties":"class");
  const mode=available.some(m=>m.id===selectedMode)?selectedMode:available[0].id;
  const classes=useMemo(()=>reportClasses(result),[result]);
  const teachers=useMemo(()=>teacherIds(result),[result]);
  const dates=useMemo(()=>reportDates(result),[result]);
  const weeks=useMemo(()=>reportingWeeks(result),[result]);
  const [fullDutyWeeks,setFullDutyWeeks]=useState(false);
  const [selectedWeek,setSelectedWeek]=useState(weeks[0]?.id??"");
  const week=weeks.find(w=>w.id===selectedWeek)??weeks[0];
  const [classId,setClass]=useState(classes[0]?.id??"");
  const [teacherId,setTeacher]=useState(teachers[0]??"");
  const [date,setDate]=useState(teachingDates(result)[0]??dates[0]??"");
  const cid=classes.some(c=>c.id===classId)?classId:classes[0]?.id??"";
  const tid=teachers.includes(teacherId)?teacherId:teachers[0]??"";
  const day=dates.includes(date)?date:dates[0]??"";
  const grid=useMemo(()=>mode==="class"||mode==="teacher"||mode==="day"?buildGrid(result,mode,mode==="class"?cid:mode==="teacher"?tid:day):null,[result,mode,cid,tid,day]);
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2" aria-label="Report views">{available.map(m=><Button key={m.id} size="sm" variant={mode===m.id?"default":"outline"} aria-pressed={mode===m.id} onClick={()=>setMode(m.id)}>{m.id==="details"&&editable?"Activity details & locks":m.label}</Button>)}</div>
    {mode==="details"&&details}
    {mode==="cover"&&<CoverRegister result={result}/>}
    {(mode==="remedial"||mode==="evening")&&week&&<Card className="p-4 space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="font-semibold">{mode==="remedial"?"Remedial & supervised study":"Evening study supervision"}</h2><select aria-label="Duty week" className={field} value={week.id} onChange={e=>setSelectedWeek(e.target.value)}>{weeks.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></div>
      <p className="text-xs text-muted-foreground">Blank cells mean no scheduled session.</p>
      <div className="overflow-x-auto"><table className="w-full text-sm text-left border-collapse"><thead className="bg-muted"><tr><th className="p-2">Class</th>{week.dates.map(d=><th key={d} className="p-2 min-w-36">{scheduleDayLabel(result,d)}</th>)}</tr></thead><tbody>{sessionGrid(result,mode,week.dates).rows.map(row=><tr key={row.key} className="border-t align-top"><th scope="row" className="p-2 font-medium whitespace-nowrap">{row.label}</th>{row.cells.map((cell,i)=><td key={week.dates[i]} className="p-2 whitespace-pre-line border-l">{cell||"—"}</td>)}</tr>)}</tbody></table></div>
    </Card>}
    {mode==="duties"&&<Card className="overflow-x-auto p-0">{result.operations_month&&<div className="p-3 flex gap-2 items-center"><Button size="sm" variant={!fullDutyWeeks?"default":"outline"} onClick={()=>setFullDutyWeeks(false)}>Selected month</Button><Button size="sm" variant={fullDutyWeeks?"default":"outline"} onClick={()=>setFullDutyWeeks(true)}>Complete duty weeks</Button></div>}<table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Date","MOD","Holiday group duty","Weekly off"].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{combinedDuties(result).filter(d=>!result.operations_month||fullDutyWeeks||d.date.startsWith(result.operations_month)).map(d=><tr key={d.date} className="border-t align-top">
      <th className="p-3 whitespace-nowrap font-medium">{scheduleDayLabel(result,d.date)}</th>
      <td className="p-3">{d.mod.map(a=>teacherName(result,a.teacher)).join(", ")||(d.holiday.length?"Group MOD":"—")}</td>
      <td className="p-3 min-w-48 space-y-2">{d.holiday.length?d.holiday.map(a=><div key={a.activity+":"+a.teacher}><div className="font-medium">{assignmentLabel(result,a)}</div><div className="text-xs text-muted-foreground">{timeLabel(a)} · {teacherName(result,a.teacher)}</div></div>):"—"}</td>
      <td className="p-3 min-w-40 space-y-2">{d.off.length?d.off.map(o=><div key={o.teacher+":"+o.duty_date}>{teacherName(result,o.teacher)}<div className="text-muted-foreground text-xs">Duty: {o.duty_date}</div></div>):"—"}</td>
    </tr>)}</tbody></table></Card>}
    {grid&&<Card className="p-4 space-y-3">
      <div className="flex flex-wrap gap-3 items-end justify-between">
        {mode==="class"&&<label className="text-xs font-medium space-y-1">{result.report_metadata?"Class":"Student group"}<select className={field} value={cid} onChange={e=>setClass(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {mode==="teacher"&&<label className="text-xs font-medium space-y-1">Teacher<select className={field} value={tid} onChange={e=>setTeacher(e.target.value)}>{teachers.map(t=><option key={t} value={t}>{teacherName(result,t)}</option>)}</select></label>}
        {mode!=="day"&&weeks.length>1&&<label className="text-xs font-medium space-y-1">Duty week<select className={field} value={week?.id??""} onChange={e=>setSelectedWeek(e.target.value)}>{weeks.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></label>}
        {mode==="day"&&<label className="text-xs font-medium space-y-1">{result.schedule_kind==="routine"?"Day":"Date"}<select className={field} value={day} onChange={e=>setDate(e.target.value)}>{dates.map(d=><option key={d} value={d}>{scheduleDayLabel(result,d)}</option>)}</select></label>}
        <span className="text-xs text-muted-foreground">{mode==="class"?"Subject (teacher code)":"Group / subject"} · Blank cells have no displayed assignment</span>
      </div>
      <h2 className="text-lg font-semibold">{grid.title}</h2>
      {grid.note&&<p className="text-xs text-muted-foreground">{grid.note}</p>}
      {editable&&<p className="text-xs text-muted-foreground">To keep a particular assignment or weekly off during regeneration, use Activity details & locks.</p>}
      <div className="overflow-x-auto rounded border">
        <table className="timetable-grid text-xs w-full"><thead><tr className="bg-muted">
          <th scope="col" className="sticky left-0 z-10 bg-muted border-r text-left px-3 py-3 min-w-32">{grid.rowLabel}</th>
          {grid.columns.map(c=><th key={c.key} scope="col" className={"border-r px-2 py-3 font-semibold whitespace-pre-line "+(c.gap?"bg-muted text-muted-foreground min-w-20":"min-w-28")}>{c.label}</th>)}
        </tr></thead><tbody>
          {grid.rows.filter(row=>mode==="day"||!week||week.dates.includes(row.key)).map(row=><tr key={row.key} className="border-t align-top">
            <th scope="row" className="sticky left-0 z-10 bg-background px-3 py-3 border-r text-left font-medium">{row.label}{row.detail&&<div className="font-normal text-muted-foreground mt-1">{row.detail}</div>}</th>
            {row.cells.map((cell,i)=><td key={grid.columns[i].key} style={!grid.columns[i].gap&&!["remedial","evening","duties"].includes(grid.columns[i].key)?{backgroundColor:lessonTone(cell,mode),color:cell&&lessonTone(cell,mode)?"#243329":undefined}:undefined} className={"border-r px-2 py-2 whitespace-pre-line text-center "+(grid.columns[i].gap?"bg-muted/60":cell?"bg-primary/5":"text-muted-foreground")}>{cell|| (grid.columns[i].gap?"":"—")}</td>)}
          </tr>)}
          {!grid.rows.length&&<tr><td colSpan={grid.columns.length+1} className="p-4 text-muted-foreground text-center">No scheduled dates.</td></tr>}
        </tbody></table>
      </div>
    </Card>}
  </div>;
}
