import { createFileRoute, Link, useRouteContext } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { teachersQuery, classesQuery, subjectsQuery, academicYearsQuery, publishedScheduleQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const Route=createFileRoute("/")({component:Dashboard});
function Dashboard(){
  const {access}=useRouteContext({from:"__root__"});
  const admin=access?.role==="admin";
  const {data:teachers}=useSuspenseQuery(teachersQuery),{data:classes}=useSuspenseQuery(classesQuery),{data:subjects}=useSuspenseQuery(subjectsQuery),{data:years}=useSuspenseQuery(academicYearsQuery);
  const active=years.find(y=>y.is_active),staff=teachers.filter(t=>t.is_active);
  const published=useQuery(publishedScheduleQuery(active?.id??null));
  const result=published.data?.result;
  return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
    <header><h1 className="text-3xl font-semibold">Dashboard</h1><p className="text-muted-foreground">JNV Satara · {active?.year_label??"Academic year not configured"}</p></header>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[["Active teachers",staff.length],["Active classes",classes.length],["Active subjects",subjects.length],["Academic year",active?.year_label??"Not set"]].map(([label,value])=><Card key={label} className="p-5"><div className="text-sm text-muted-foreground">{label}</div><div className="text-2xl font-semibold">{value}</div></Card>)}</div>
    <Card className="p-5 space-y-3"><h2 className="font-semibold">School directory</h2>
      <p className="text-sm">{staff.length&&classes.length&&subjects.length?"Current active school records.":"No complete active school directory. Import the reviewed timetable and staff workbooks first."}</p>
      {admin&&<div className="flex flex-wrap gap-2"><Button asChild><Link to="/import">Import Excel</Link></Button><Button variant="outline" asChild><Link to="/teachers">Teachers</Link></Button><Button variant="outline" asChild><Link to="/classes">Classes</Link></Button><Button variant="outline" asChild><Link to="/subjects">Subjects</Link></Button></div>}
    </Card>
    <div className="grid md:grid-cols-2 gap-4"><Card className="p-5 space-y-3"><h2 className="font-semibold">Regular timetable</h2>
      <p className="text-sm text-muted-foreground">{published.isError?"Schedule unavailable":active&&published.isPending?"Loading…":result?.schedule_kind==="routine"||published.data?.routine?"Published · Monday–Saturday":"No regular timetable published"}</p>
      <div className="flex flex-wrap gap-2">{admin&&<Button asChild><Link to="/generate">Generate / review draft</Link></Button>}<Button variant="outline" asChild><Link to="/timetable">View timetable</Link></Button></div></Card>
      <Card className="p-5 space-y-3"><h2 className="font-semibold">Weekly duties & cover</h2><p className="text-sm text-muted-foreground">{result?.schedule_kind==="operations"?published.data!.horizon_start+" – "+published.data!.horizon_end+" · "+result.weekly_off.length+" weekly offs":"No published dated duty week"}</p>{admin&&<Button asChild><Link to="/operations">Manage weekly operations</Link></Button>}<Button variant="outline" asChild><Link to="/workload">Workload & reports</Link></Button></Card></div>
  </div>;
}
