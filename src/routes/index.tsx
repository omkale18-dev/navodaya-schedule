import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { teachersQuery, classesQuery, subjectsQuery, academicYearsQuery, publishedScheduleQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Users, GraduationCap, BookOpen, CalendarDays, CalendarCheck, ArrowRight, ClipboardList, FileUp, BarChart3, CheckCircle2 } from "lucide-react";

export const Route=createFileRoute("/")({component:Dashboard});
function Dashboard(){
  const {access}=useRouteContext({from:"__root__"});
  const admin=access?.role==="admin";
  const {data:teachers}=useSuspenseQuery(teachersQuery),{data:classes}=useSuspenseQuery(classesQuery),{data:subjects}=useSuspenseQuery(subjectsQuery),{data:years}=useSuspenseQuery(academicYearsQuery);
  const active=years.find(y=>y.is_active),staff=teachers.filter(t=>t.is_active);
  const published=useQuery(publishedScheduleQuery(active?.id??null));
  const result=published.data?.result;
  const regularReady=result?.schedule_kind==="routine"||!!published.data?.routine;
  const dutiesReady=result?.schedule_kind==="operations";
  const metrics=[
    {label:"Active teachers",value:staff.length,icon:Users,tone:"stat-sage"},
    {label:"Classes",value:classes.length,icon:GraduationCap,tone:"stat-leaf"},
    {label:"Subjects",value:subjects.length,icon:BookOpen,tone:"stat-sand"},
    {label:"Academic year",value:active?.year_label??"Not set",icon:CalendarDays,tone:"stat-rose"},
  ];
  return <div className="p-2 sm:p-4 lg:p-6 mx-auto space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-3xl font-semibold">Dashboard</h1><p className="mt-1 text-muted-foreground">Welcome to JNV Satara.</p></div>
      <span className="inline-flex items-center gap-2 rounded-lg bg-card border px-3 py-2 text-sm"><CalendarDays className="size-4 text-primary"/>{active?.year_label??"Academic year not set"}</span>
    </header>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">{metrics.map(({label,value,icon:Icon,tone})=><Card key={label} className={tone+" p-4 sm:p-5 border-0 shadow-none min-w-0"}><Icon className="size-5 mb-4" aria-hidden="true"/><div className="text-sm font-medium">{label}</div><div className="text-2xl sm:text-3xl font-semibold tabular-nums mt-1 break-words">{value}</div></Card>)}</div>
    <div className="grid lg:grid-cols-2 gap-4">
      <Card className="p-5 space-y-4"><h2 className="text-lg font-semibold">Quick actions</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          {admin&&<Button asChild className="h-auto min-h-16 justify-start whitespace-normal"><Link to="/generate"><CalendarDays/>Create timetable<ArrowRight className="ml-auto"/></Link></Button>}
          {admin&&<Button variant="secondary" asChild className="h-auto min-h-16 justify-start whitespace-normal"><Link to="/generate" hash="weekly-duties"><ClipboardList/>Plan monthly duties<ArrowRight className="ml-auto"/></Link></Button>}
          <Button variant="outline" asChild className="h-auto min-h-16 justify-start whitespace-normal"><Link to="/timetable"><CalendarCheck/>View timetable<ArrowRight className="ml-auto"/></Link></Button>
          <Button variant="outline" asChild className="h-auto min-h-16 justify-start whitespace-normal"><Link to="/workload"><BarChart3/>View reports<ArrowRight className="ml-auto"/></Link></Button>
        </div>
      </Card>
      <Card className="p-5 space-y-4"><h2 className="text-lg font-semibold">Timetable status</h2>
        {published.isError?<p className="text-sm text-destructive">Cannot load timetables.</p>:active&&published.isPending?<p className="text-sm text-muted-foreground">Loading timetables…</p>:<>
          <div className="flex items-center gap-3"><span className="rounded-lg bg-muted p-3 text-primary">{regularReady?<CheckCircle2 className="size-5"/>:<CalendarDays className="size-5"/>}</span><div className="min-w-0 flex-1"><p className="font-medium">Regular timetable</p><p className="text-sm text-muted-foreground">{regularReady?"Ready · Monday–Saturday":"Not finalized yet"}</p></div>{regularReady&&<Button variant="ghost" size="sm" asChild><Link to="/timetable">View <ArrowRight/></Link></Button>}</div>
          <div className="border-t pt-4 flex items-center gap-3"><span className="rounded-lg bg-muted p-3 text-primary"><ClipboardList className="size-5"/></span><div className="min-w-0 flex-1"><p className="font-medium">Monthly duties</p><p className="text-sm text-muted-foreground">{dutiesReady?published.data!.horizon_start+" – "+published.data!.horizon_end:"Not finalized yet"}</p>{dutiesReady&&<p className="text-xs text-muted-foreground">{result!.weekly_off.length} weekly offs in saved plan</p>}</div>{admin&&<Button variant="ghost" size="sm" asChild><Link to="/operations">View <ArrowRight/></Link></Button>}</div>
        </>}
      </Card>
    </div>
    <Card className="p-5 space-y-3"><h2 className="text-lg font-semibold">School directory</h2>
      <p className="text-sm text-muted-foreground">{staff.length&&classes.length&&subjects.length?"School records are available.":"Add school data to get started."}</p>
      {admin&&<div className="flex flex-wrap gap-2"><Button variant="secondary" asChild><Link to="/import"><FileUp/>Import Excel</Link></Button><Button variant="outline" asChild><Link to="/teachers">Teachers</Link></Button><Button variant="outline" asChild><Link to="/classes">Classes</Link></Button><Button variant="outline" asChild><Link to="/subjects">Subjects</Link></Button></div>}
    </Card>
  </div>;
}
