import { useState } from "react";
import { Button } from "@/components/ui/button";
import { clock, kindLabels, activityTeacherPool, type Activity, type Kind, type Plan } from "@/lib/schedule-plan";
import { groupDescription } from "@/lib/schedule-views";
import { DEFAULT_BELLS, teachingDates, weekday, nextId, releaseLocks, removeActivities,
  splitEntireClass, mergeClassLessons, setTeachingDay, setRemedialDay, setHolidayDuty,
  copyEveningDay, setRemedialChoice, addRemedialSession, updateRemedialSession, remedialSubjects } from "@/lib/plan-editor";

export const field = "h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full";
const panel = "rounded-lg border p-4 space-y-3";
type Props = { plan: Plan; edit: (fn: (p: Plan)=>void)=>void; teacherNames: Record<string,string>; classNames: Record<string,string>; section: "staff"|"classes"|"activities" };
const roles = ["remedial","evening","mod","holiday_duty"] as const;
const toggle = (ids:string[],id:string,on:boolean) => on ? [...new Set([...ids,id])] : ids.filter(x=>x!==id);
const toMinutes = (s:string) => { const [h,m]=s.split(":").map(Number); return h*60+m; };
const subjectName = (p:Plan,id?:string) => p.subjects.find(s=>s.id===id)?.name??"Supervised study";
const compactGroups = (p:Plan,ids:string[],names:Record<string,string>) => groupDescription({
  status:"FEASIBLE",assignments:[],weekly_off:[],
  group_labels:Object.fromEntries(p.groups.map(g=>[g.id,g.label??g.id])),
  report_metadata:{classes:Object.entries(names).map(([id,name],display_order)=>({id,name,display_order})),
    groups:p.groups,calendar:[],periods:{},teachers:[]}
},ids);
const activityName = (p:Plan,a:Activity) => a.label ?? (a.kind==="class"?subjectName(p,a.subject):a.kind==="holiday_duty"?a.id.replace("holiday:",""):kindLabels[a.kind]);

function Check({ label,checked,onChange,disabled }: {label:string;checked:boolean;onChange:(v:boolean)=>void;disabled?:boolean}) {
  return <label className="flex gap-2 items-center text-sm"><input type="checkbox" disabled={disabled} checked={checked} onChange={e=>onChange(e.target.checked)}/>{label}</label>;
}
function Pick({label,items,value,onChange}: {label:string;items:{id:string;name:string}[];value:string[];onChange:(ids:string[])=>void}) {
  return <details className="rounded border p-2"><summary className="cursor-pointer text-sm">{label} ({value.length} selected)</summary>
    <div className="grid sm:grid-cols-2 gap-2 mt-2 max-h-52 overflow-auto">{items.map(x=><Check key={x.id} label={x.name} checked={value.includes(x.id)} onChange={on=>onChange(toggle(value,x.id,on))}/>)}</div></details>;
}
function GroupPick({p,ids,onChange,filter}: {p:Plan;ids:string[];onChange:(ids:string[])=>void;filter?:(g:Plan["groups"][number])=>boolean}) {
  return <Pick label="Student groups" items={p.groups.filter(g=>!filter||filter(g)).map(g=>({id:g.id,name:g.label??g.id}))} value={ids} onChange={onChange}/>;
}
function WindowField({value,onChange}: {value:number[];onChange:(v:number[])=>void}) {
  return <div className="flex flex-wrap gap-2 items-center"><label className="text-xs">Start <input className={field} type="time" value={clock(value[0])} onChange={e=>{if(e.target.value)onChange([toMinutes(e.target.value),value[1]]);}}/></label>
    <label className="text-xs">End <input className={field} type="time" value={clock(value[1])} onChange={e=>{if(e.target.value)onChange([value[0],toMinutes(e.target.value)]);}}/></label></div>;
}
function TeacherPick({p,a,names,edit}: {p:Plan;a:Activity;names:Record<string,string>;edit:Props["edit"]}) {
  const eligible=p.teachers.filter(t=>t.active&&(!a.gender||t.gender===a.gender)&&(a.kind==="class"||t.roles.includes(a.kind))&&(!(a.kind==="class"&&a.mode!=="supervise"||a.mode==="teach")||!!a.subject&&t.subjects.includes(a.subject)));
  const update=(ids?:string[])=>edit(q=>{q.activities.find(x=>x.id===a.id)!.eligible_teachers=ids;releaseLocks(q,[a.id]);});
  return <div className="space-y-2"><Check label={a.grade_pool?"Let engine choose from grade-qualified staff":"Let engine choose any eligible teacher"} checked={a.eligible_teachers===undefined} onChange={on=>update(on?undefined:eligible.filter(t=>!a.grade_pool||a.grade_pool.includes(t.id)).map(t=>t.id))}/>
    {a.eligible_teachers!==undefined&&<Pick label="Allowed teachers" items={eligible.map(t=>({id:t.id,name:(names[t.id]??t.id)+(a.grade_preferred&&!a.grade_preferred.includes(t.id)?" · grade exception":"")}))} value={a.eligible_teachers} onChange={update}/>}
    <p className="text-xs text-muted-foreground">{eligible.filter(t=>!activityTeacherPool(a)||activityTeacherPool(a)!.includes(t.id)).length} eligible staff before time and workload checks.</p></div>;
}
function Staff({plan:p,edit,teacherNames}:Props) {
  const [search,setSearch]=useState("");
  const [selected,setSelected]=useState("");
  const filtered=p.teachers.filter(t=>t.active&&(teacherNames[t.id]??t.id).toLowerCase().includes(search.toLowerCase()));
  const t=filtered.find(t=>t.id===selected)??filtered[0];
  const patch=(fn:(x:Plan["teachers"][number])=>void)=>{if(t)edit(q=>fn(q.teachers.find(x=>x.id===t.id)!));};
  return <div className="space-y-4">
    <div><h2 className="font-semibold text-lg">Staff eligibility</h2><p className="text-sm text-muted-foreground">Confirm gender for residential duties, subject qualifications, weekly limits and leave. Staff records remain unchanged.</p></div>
    <div className="grid md:grid-cols-[minmax(180px,1fr)_2fr] gap-4">
      <div className="border rounded-lg p-3 space-y-2"><input className={field+" w-full"} placeholder="Search teacher" aria-label="Search teacher" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="max-h-96 overflow-auto space-y-1">{filtered.map(x=><button key={x.id} type="button" className={"w-full text-left rounded px-3 py-2 text-sm "+(t?.id===x.id?"bg-primary text-primary-foreground":"hover:bg-muted")} onClick={()=>setSelected(x.id)}>{teacherNames[x.id]??x.id}{!x.gender&&(x.roles.includes("evening")||x.roles.includes("holiday_duty"))&&" · confirm gender"}</button>)}
        {!filtered.length&&<p className="text-sm text-muted-foreground p-2">No active teachers match.</p>}</div></div>
      {t&&<div className={panel}><h3 className="font-semibold">{teacherNames[t.id]??t.id}</h3>
        <label className="text-sm">Gender for duty allocation <select className={field} value={t.gender??""} onChange={e=>patch(x=>{x.gender=(e.target.value||undefined) as typeof t.gender;})}><option value="">Unconfirmed</option><option value="male">Male</option><option value="female">Female</option></select></label>
        <div className="grid sm:grid-cols-2 gap-3">{roles.map(k=><Check key={k} label={kindLabels[k]} checked={t.roles.includes(k)} onChange={on=>patch(x=>{x.roles=toggle(x.roles,k,on) as Kind[];})}/>)}</div>
        <div className="grid sm:grid-cols-3 gap-3">{([["max_main_weekly","Class periods"],["max_remedial_weekly","Remedial sessions"],["max_evening_weekly","Evening sessions"]] as const).map(([k,label])=><label key={k} className="text-xs">{label} / week<input className={field+" block w-full mt-1"} type="number" min={0} value={t[k]??""} placeholder="No weekly cap" onChange={e=>patch(x=>{x[k]=e.target.value===""?undefined:Number(e.target.value);})}/></label>)}</div>
        <Pick label="Qualified subjects" items={p.subjects.map(s=>({id:s.id,name:s.name}))} value={t.subjects} onChange={ids=>patch(x=>{x.subjects=ids;})}/>
        {p.planning_mode!=="routine"&&<Pick label="Unavailable dates" items={p.calendar.map(d=>({id:d.id,name:weekday(d.id)+" "+d.id}))} value={t.unavailable_dates??[]} onChange={ids=>patch(x=>{x.unavailable_dates=ids;})}/>}
      </div>}
    </div>
  </div>;
}
function Curriculum({plan:p,edit,teacherNames,classNames}:Props) {
  const [classId,setClassId]=useState("");
  const [groupNames,setGroupNames]=useState("");
  const [merge,setMerge]=useState<Record<string,string>>({});
  const [newSubject,setNewSubject]=useState("");
  const cid=classId||Object.keys(classNames)[0]||"";
  const groups=p.groups.filter(g=>g.class_id===cid);
  const rows=p.activities.filter(a=>a.kind==="class"&&a.groups?.some(id=>groups.some(g=>g.id===id)));
  const patch=(id:string,fn:(a:Activity)=>void)=>edit(q=>{fn(q.activities.find(a=>a.id===id)!);releaseLocks(q,[id]);});
  return <div className="space-y-4"><div><h2 className="font-semibold text-lg">Class curriculum & practicals</h2><p className="text-sm text-muted-foreground">Review the exact weekly periods and daily core subjects. Whole-class lessons include boys and girls together; groups are only used for practicals, electives and residential supervision.</p></div>
    <label className="text-sm">Class <select className={field} value={cid} onChange={e=>{setClassId(e.target.value);setGroupNames("");}}>{Object.entries(classNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    <div className={panel}><h3 className="font-medium text-sm">Student groups</h3><p className="text-sm">{classNames[cid]} · whole class (boys and girls together)</p>
      <details><summary className="cursor-pointer text-sm">Split into elective / practical batches</summary><p className="text-xs text-muted-foreground my-2">Each existing group is partitioned into the named batches; all lesson and supervision references expand automatically. Then select the correct groups on each subject row. Only split once unless you need another subdivision.</p>
        <div className="flex flex-wrap gap-2"><input className={field+" flex-1"} aria-label="Batch names separated by commas" value={groupNames} placeholder="Batch A, Batch B" onChange={e=>setGroupNames(e.target.value)}/><Button variant="outline" disabled={!cid||!groupNames.trim()} onClick={()=>{edit(q=>splitEntireClass(q,cid,groupNames.split(",")));setGroupNames("");}}>Create batches</Button></div></details>
    </div>
    {rows.map(a=><div className={panel} key={a.id}><div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-semibold">{a.label??subjectName(p,a.subject)}</h3><div className="flex gap-2"><Button size="sm" variant="outline" onClick={()=>edit(q=>{q.activities.push({...structuredClone(a),id:nextId(q,"class:custom")});})}>Duplicate for split</Button><Button size="sm" variant="ghost" onClick={()=>edit(q=>removeActivities(q,[a.id]))}>Remove</Button></div></div>
      {p.planning_mode==="routine"&&p.policy?.educational_quality?<div className="space-y-2">
        <div className="grid grid-cols-2 gap-2"><label className="text-xs">Weekly periods (exact)<input className={field+" w-full block mt-1"} type="number" min={1} max={48} value={a.min_count} onChange={e=>patch(a.id,x=>{x.min_count=x.target_count=x.max_count=Number(e.target.value);})}/></label>
        <label className="text-xs">Consecutive block<input className={field+" w-full block mt-1"} type="number" min={1} max={3} value={a.block_periods??1} onChange={e=>patch(a.id,x=>{x.block_periods=Number(e.target.value);})}/></label></div>
        <label className="text-xs">Minimum teaching days <select className={field} value={a.core_daily?a.dates.length:(a.min_teaching_days??"")} disabled={!!a.core_daily} onChange={e=>patch(a.id,x=>{x.min_teaching_days=e.target.value?Number(e.target.value):undefined;})}>
          <option value="">Smart engine selects</option>{Array.from({length:a.dates.length},(_,i)=><option key={i} value={i+1}>{i+1}{i+1===a.dates.length?" (every teaching day)":""}</option>)}</select></label>
        <Check label="Same period every teaching day" checked={!!a.core_daily} onChange={on=>patch(a.id,x=>{x.core_daily=on;if(on)x.min_teaching_days=x.dates.length;else delete x.fixed_period;})}/>
        {a.reference_period!==undefined&&<p className="text-xs text-muted-foreground">Original timetable: P{a.reference_period} daily. Reference only unless you explicitly fix a slot.</p>}
        {a.core_daily&&<label className="text-xs">Fixed slot <select className={field} value={a.fixed_period??""} onChange={e=>patch(a.id,x=>{x.fixed_period=e.target.value?Number(e.target.value):undefined;})}><option value="">Smart engine selects</option>{Array.from({length:8},(_,i)=><option key={i} value={i+1}>P{i+1}</option>)}</select></label>}
        <details><summary className="cursor-pointer text-xs">Practical room / equipment</summary><label className="text-xs">Shared room (optional) <input className={field} value={a.room??""} placeholder="e.g. Physics lab" onChange={e=>patch(a.id,x=>{x.room=e.target.value||undefined;})}/></label>{a.parallel_key&&<p className="text-xs">Rotating practical: synchronized with the other batch.</p>}</details>
      </div>:<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{([["min_count","Minimum"],["target_count","Target"],["max_count","Maximum"],["block_periods","Consecutive block"]] as const).map(([k,label])=><label key={k} className="text-xs">{label}<input className={field+" w-full block mt-1"} type="number" min={k==="block_periods"?1:0} max={k==="block_periods"?3:56} value={a[k]??(k==="block_periods"?1:a.min_count)} onChange={e=>patch(a.id,x=>{x[k]=Number(e.target.value);})}/></label>)}</div>}
      <p className="text-xs text-muted-foreground">{compactGroups(p,a.groups??[],classNames)||"No groups"}</p>
      <GroupPick p={p} ids={a.groups??[]} filter={g=>g.class_id===cid||!!a.groups?.includes(g.id)} onChange={ids=>patch(a.id,x=>{x.groups=ids;})}/>
      <details><summary className="cursor-pointer text-sm">Teacher restrictions / combined class</summary><div className="mt-2 space-y-3"><TeacherPick p={p} a={a} names={teacherNames} edit={edit}/>
        <div className="flex flex-wrap items-center gap-2"><select className={field+" flex-1"} aria-label="Combine with same subject lesson" value={merge[a.id]??""} onChange={e=>setMerge(m=>({...m,[a.id]:e.target.value}))}><option value="">Combine with another lesson…</option>{p.activities.filter(b=>b.kind==="class"&&b.id!==a.id&&b.subject===a.subject).map(b=><option key={b.id} value={b.id}>{compactGroups(p,b.groups??[],classNames)}</option>)}</select>
          <Button size="sm" variant="outline" disabled={!merge[a.id]} onClick={()=>edit(q=>mergeClassLessons(q,a.id,merge[a.id]))}>Combine</Button></div></div></details></div>)}
    <div className="flex items-center flex-wrap gap-2"><select className={field} aria-label="New lesson subject" value={newSubject} onChange={e=>setNewSubject(e.target.value)}><option value="">Select a subject</option>{p.subjects.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <Button variant="outline" disabled={!newSubject||!groups.length} onClick={()=>edit(q=>{q.activities.push({id:nextId(q,"class:custom"),kind:"class",dates:teachingDates(q),groups:groups.map(g=>g.id),subject:newSubject,min_count:1,max_count:1,target_count:1});})}>Add lesson requirement</Button></div>
  </div>;
}
function Activities({plan:p,edit,teacherNames,classNames}:Props) {
  const tabs=["Calendar","Remedial","Evening","Duties & offs","Locks"] as const;
  const [tab,setTab]=useState<typeof tabs[number]>("Calendar");
  const [date,setDate]=useState("");
  const [classId,setClassId]=useState("");
  const days=tab==="Duties & offs"?p.calendar.map(d=>d.id):teachingDates(p);
  const day=days.includes(date)?date:days[0]??"";
  const cid=classId||Object.keys(classNames)[0]||"";
  const classGroups=p.groups.filter(g=>g.class_id===cid);
  const patch=(id:string,fn:(a:Activity)=>void)=>edit(q=>{fn(q.activities.find(a=>a.id===id)!);releaseLocks(q,[id]);});
  return <div className="space-y-4"><h2 className="font-semibold text-lg">Calendar & residential activities</h2>
    <div className="flex flex-wrap gap-2">{tabs.filter(t=>p.planning_mode!=="routine"||t!=="Duties & offs").map(t=><Button key={t} size="sm" variant={tab===t?"default":"outline"} onClick={()=>setTab(t)}>{t}</Button>)}</div>
    {tab==="Calendar"&&<><p className="text-sm text-muted-foreground">{p.planning_mode==="routine"?"The regular timetable covers Monday–Saturday. Review academic bell timings below.":"Mark teaching and holiday-duty days. Closing a teaching day removes its dated requirements and locks; review weekly period totals afterward."}</p>
      {p.planning_mode!=="routine"&&<div className="overflow-auto"><table className="w-full text-sm"><thead><tr className="text-left bg-muted">{["Date","Academic hours","Remedial","Holiday duty"].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{p.calendar.map(d=><tr className="border-t" key={d.id}><td className="p-2">{weekday(d.id)} {d.id}</td>
        <td className="p-2"><Check label="Teaching" checked={!!d.teaching} disabled={!!d.holiday_duty} onChange={on=>edit(q=>setTeachingDay(q,d.id,on))}/></td>
        <td className="p-2"><Check label="Required" checked={!!d.require_remedial} disabled={!d.teaching} onChange={on=>edit(q=>setRemedialDay(q,d.id,on))}/></td>
        <td className="p-2"><Check label="Six duty roles" checked={!!d.holiday_duty} disabled={!!d.teaching} onChange={on=>edit(q=>setHolidayDuty(q,d.id,on))}/></td></tr>)}</tbody></table></div>}
      <details className={panel}><summary className="cursor-pointer font-medium">Academic bell timings</summary><p className="text-xs text-muted-foreground">Keep at least 10 minutes for recess and continuous timing between ordinary consecutive periods. The engine validates the grid.</p>
        <div className="grid md:grid-cols-2 gap-3">{Object.entries(p.periods??DEFAULT_BELLS).map(([band,periods])=><div className="space-y-2" key={band}><h3 className="capitalize text-sm font-semibold">{band}</h3>{periods.map((w,i)=><div className="flex items-center gap-2" key={i}><span className="text-xs w-8">P{i+1}</span><WindowField value={w} onChange={v=>edit(q=>{q.periods??=structuredClone(DEFAULT_BELLS);q.periods[band][i]=v; q.locked=(q.locked??[]).filter(l=>q.activities.find(a=>a.id===l.activity)?.kind!=="class");})}/></div>)}</div>)}</div>
      </details></>}
    {["Remedial","Evening","Duties & offs"].includes(tab)&&<label className="text-sm">Date <select className={field} value={day} onChange={e=>setDate(e.target.value)}>{days.map(d=><option key={d} value={d}>{weekday(d)}{p.planning_mode!=="routine"?" "+d:""}</option>)}</select></label>}
    {tab==="Remedial"&&<><p className="text-sm text-muted-foreground">Smart mode allows a qualified demanding-subject lesson or supervised study. Customize groups and session times if necessary.</p><label className="text-sm">Class <select className={field} value={cid} onChange={e=>setClassId(e.target.value)}>{Object.entries(classNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
      {(p.choice_sets??[]).map(c=>({c,options:p.activities.filter(a=>c.activities.includes(a.id))})).filter(({options})=>options[0]?.kind==="remedial"&&options[0].dates.includes(day)&&options[0].groups?.some(id=>classGroups.some(g=>g.id===id))).map(({c,options})=>{
        const a=options[0],mode=options.length>1?"smart":a.subject?"teach":"study";
        const allowed=remedialSubjects(p,a.groups??[]);
        const changeChoice=(next:"smart"|"study"|"teach",sub?:string)=>edit(q=>setRemedialChoice(q,c.id,next,sub));
        return <div className={panel} key={c.id}><div className="flex justify-between gap-2"><h3 className="font-medium">{compactGroups(p,a.groups??[],classNames)}</h3><Button size="sm" variant="ghost" onClick={()=>edit(q=>removeActivities(q,c.activities))}>Remove</Button></div>
          <WindowField value={a.windows?.[0]??[915,960]} onChange={v=>edit(q=>updateRemedialSession(q,c.id,a.groups??[],v))}/>
          <GroupPick p={p} ids={a.groups??[]} filter={g=>g.class_id===cid||!!a.groups?.includes(g.id)} onChange={ids=>edit(q=>{updateRemedialSession(q,c.id,ids,a.windows?.[0]??[915,960]);setRemedialChoice(q,c.id,mode==="teach"?"smart":mode);})}/>
          <div className="flex gap-2 flex-wrap"><select aria-label="Remedial mode" className={field} value={mode} onChange={e=>changeChoice(e.target.value as typeof mode,allowed[0])}><option value="smart">Smart: teach or study</option><option value="study">Supervised study only</option><option value="teach" disabled={!allowed.length}>Specific subject</option></select>
          {mode==="teach"&&<select aria-label="Remedial subject" className={field} value={a.subject} onChange={e=>changeChoice("teach",e.target.value)}>{allowed.map(id=><option key={id} value={id}>{subjectName(p,id)}</option>)}</select>}</div>
        </div>;
      })}
      {p.activities.filter(a=>a.kind==="remedial"&&a.dates.includes(day)&&a.min_count>0&&a.groups?.some(id=>classGroups.some(g=>g.id===id))).map(a=><div className={panel} key={a.id}><h3 className="font-medium">{subjectName(p,a.subject)} (required)</h3><WindowField value={a.windows?.[0]??[915,960]} onChange={v=>patch(a.id,x=>{x.windows=[v];})}/><TeacherPick p={p} a={a} names={teacherNames} edit={edit}/></div>)}
      <Button variant="outline" disabled={!day||!classGroups.length} onClick={()=>edit(q=>{addRemedialSession(q,day,classGroups.map(g=>g.id),[915,960],"smart");})}>Add remedial session</Button></>}
    {tab==="Evening"&&<><p className="text-sm text-muted-foreground">Every student group needs exactly one evening supervision session per teaching day. Gender-matched staff and workload are checked automatically.</p>
      {p.activities.filter(a=>a.kind==="evening"&&a.dates.includes(day)).map(a=><div className={panel} key={a.id}><div className="flex justify-between gap-2"><h3 className="font-medium capitalize">{a.gender} supervision</h3><Button size="sm" variant="ghost" onClick={()=>edit(q=>removeActivities(q,[a.id]))}>Remove</Button></div>
        <p className="text-xs">{compactGroups(p,a.groups??[],classNames)}</p>
        <WindowField value={a.windows?.[0]??[1110,1200]} onChange={v=>patch(a.id,x=>{x.windows=[v];})}/>
        <GroupPick p={p} ids={a.groups??[]} filter={g=>g.gender===a.gender} onChange={ids=>patch(a.id,x=>{x.groups=ids;})}/>
        <TeacherPick p={p} a={a} names={teacherNames} edit={edit}/></div>)}
      <div className="flex gap-2 flex-wrap">{(["male","female"] as const).map(gender=><Button key={gender} variant="outline" disabled={!day} onClick={()=>edit(q=>{q.activities.push({id:nextId(q,"evening:"+day),kind:"evening",dates:[day],gender,groups:[],windows:[[1110,1200]],min_count:1,max_count:1});})}>Add {gender} group</Button>)}
        <Button variant="outline" disabled={!day} onClick={()=>{if(window.confirm("Replace evening requirements and their locks on all other teaching days?"))edit(q=>copyEveningDay(q,day));}}>Copy arrangement to all teaching days</Button></div></>}
    {tab==="Duties & offs"&&<><p className="text-sm text-muted-foreground">MOD may teach during the day. Six holiday-duty roles earn compensatory weekly offs in the next teaching week. The engine allocates at most two offs a day and avoids Physics and Chemistry conflicts. Confirm actual holiday-duty staff if known.</p>
      {p.activities.filter(a=>["mod","holiday_duty"].includes(a.kind)&&a.dates.includes(day)).map(a=><div className={panel} key={a.id}><h3 className="font-medium">{activityName(p,a)}</h3>
        {a.kind==="holiday_duty"&&<><label className="text-xs">Duty role <input className={field} value={a.label??a.id.replace("holiday:","")} maxLength={120} onChange={e=>patch(a.id,x=>{x.label=e.target.value;})}/></label><WindowField value={a.windows?.[0]??[630,750]} onChange={v=>patch(a.id,x=>{x.windows=[v];})}/></>}
        <TeacherPick p={p} a={a} names={teacherNames} edit={edit}/></div>)}
      {!p.activities.some(a=>["mod","holiday_duty"].includes(a.kind)&&a.dates.includes(day))&&<p className="text-sm text-muted-foreground">No duties on this date.</p>}</>}
    {tab==="Locks"&&<><p className="text-sm text-muted-foreground">Lock an assignment or weekly off from a verified draft, then regenerate. Editing the corresponding requirement may clear its assignment locks.</p>
      {(p.locked??[]).map((l,i)=><div key={i} className="flex gap-2 flex-wrap items-center border-b py-2 text-sm"><span>{l.date} · {clock(l.start)} · {p.activities.find(a=>a.id===l.activity)?activityName(p,p.activities.find(a=>a.id===l.activity)!):l.activity} · {teacherNames[l.teacher]??l.teacher}</span><Button size="sm" variant="outline" onClick={()=>edit(q=>{q.locked=q.locked?.filter((_,j)=>i!==j);})}>Unlock</Button></div>)}
      {(p.locked_weekly_off??[]).map((l,i)=><div key={"off"+i} className="flex gap-2 flex-wrap items-center border-b py-2 text-sm"><span>Weekly off · {l.date} · {teacherNames[l.teacher]??l.teacher}</span><Button size="sm" variant="outline" onClick={()=>edit(q=>{q.locked_weekly_off=q.locked_weekly_off?.filter((_,j)=>i!==j);})}>Unlock</Button></div>)}
      {!p.locked?.length&&!p.locked_weekly_off?.length&&<p className="text-sm text-muted-foreground">No locks.</p>}</>}
  </div>;
}
export function ScheduleSetup(props:Props) {
  return props.section==="staff"?<Staff {...props}/>:props.section==="classes"?<Curriculum {...props}/>:<Activities {...props}/>;
}
