import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { academicYearsQuery, publishedScheduleQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CoverRegister } from "@/components/CoverRegister";
import { ScheduleDownload, ScheduleReport } from "@/components/ScheduleReport";
import { SubstitutionPanel } from "@/components/SubstitutionPanel";

export const Route=createFileRoute("/operations")({component:Operations});
function Operations(){
  const {data:years}=useSuspenseQuery(academicYearsQuery);
  const year=years.find(y=>y.is_active);
  const published=useQuery(publishedScheduleQuery(year?.id??null));
  const nav=useNavigate();
  const current=published.data,week=current?.result.schedule_kind==="operations"?current:null;
  const routine=!!(current?.routine||current?.result.schedule_kind==="routine");
  return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-4">
    <header><h1 className="text-3xl font-semibold">Monthly & weekly operations</h1><p className="text-muted-foreground">MOD, holiday duty, earned weekly off and dated teacher substitutions.</p></header>
    {published.isError?<Card className="p-4 text-destructive">Could not load the published schedule.</Card>:year&&published.isPending?<p>Loading…</p>:
    <Card className="p-5 space-y-3"><h2 className="font-semibold">{week?"Published duty plan: "+week.horizon_start+" – "+week.horizon_end:"No dated duty plan published"}</h2>
      <p className="text-sm text-muted-foreground">{routine?"Select the month or teaching week, generate and publish the duty plan. The regular timetable stays fixed.":"First publish a verified regular timetable. This establishes the lessons that must be covered during weekly offs."}</p>
      <Button asChild><Link to="/generate" hash={routine?"weekly-duties":undefined}>{routine?"Plan / review duties":"Generate / publish regular timetable"}</Link></Button>
      {week&&<ScheduleDownload result={week.result} start={week.horizon_start} end={week.horizon_end} status="published" yearLabel={year?.year_label}/>}
      {week&&<Button asChild variant="outline"><Link to="/workload" search={{version:week.id}}>Workload & reports</Link></Button>}
    </Card>}
    {week&&year&&<><CoverRegister result={week.result}/><SubstitutionPanel key={week.id} year={year.id} version={week} onDraft={id=>{void nav({to:"/generate",search:{version:id}});}}/><ScheduleReport result={week.result}/></>}
  </div>;
}
