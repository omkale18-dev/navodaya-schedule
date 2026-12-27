import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { classesQuery, teachersQuery, subjectsQuery, slotsQuery, academicYearsQuery, publishedScheduleQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download, FileSpreadsheet } from "lucide-react";
import { exportTimetableXlsx, downloadBlob } from "@/lib/exporter";
import { ScheduleDownload } from "@/components/ScheduleReport";
import { toast } from "sonner";

export const Route = createFileRoute("/export")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(teachersQuery);
    context.queryClient.ensureQueryData(subjectsQuery);
    context.queryClient.ensureQueryData(academicYearsQuery);
  },
  component: ExportPage,
});

function ExportPage() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const activeYear = years.find((y) => y.is_active) ?? years[0];
  const { data: slots = [] } = useQuery(slotsQuery(activeYear?.id ?? null));
  const published = useQuery(publishedScheduleQuery(activeYear?.id ?? null));

  const ready = activeYear && slots.length > 0;

  async function handleExcel() {
    try {
      const blob = await exportTimetableXlsx({
        yearLabel: activeYear!.year_label,
        classes: classes as any, teachers: teachers as any, subjects: subjects as any,
        slots: slots as any,
      });
      downloadBlob(blob, `JNV-Satara-Timetable-${activeYear!.year_label}.xlsx`);
      toast.success("Excel downloaded");
    } catch (e: any) {
      toast.error(e.message ?? "Export failed");
    }
  }

  if (activeYear && published.isPending) return <div className="p-8">Loading published schedule…</div>;
  if (published.isError) return <div className="p-8 text-destructive">Published schedule could not be loaded; export stopped to avoid stale data.</div>;
  if (published.data) {
    const v = published.data;
    return <div className="p-8 max-w-3xl mx-auto space-y-4"><h1 className="text-3xl font-semibold">Reports & export</h1>
      <Card className="p-6 space-y-3"><h2 className="font-semibold">{v.result.schedule_kind==="routine"?"Regular timetable":"Published weekly schedule"}</h2>
        <p className="text-sm text-muted-foreground">{v.result.schedule_kind==="routine"?"Recurring Monday–Saturday schedule.":v.horizon_start+" – "+v.horizon_end+". Includes weekly duties, offs and substitutions."} Print-ready class, teacher and day-wise grids, remedial, evening study and workload.</p>
        <ScheduleDownload result={v.result} start={v.horizon_start} end={v.horizon_end} status="published" yearLabel={activeYear?.year_label}/>
      </Card>{v.routine&&<Card className="p-6 space-y-3"><h2 className="font-semibold">Regular timetable</h2><p className="text-sm text-muted-foreground">Download the unchanged weekly pattern.</p><ScheduleDownload result={v.routine.result} start={v.routine.horizon_start} end={v.routine.horizon_end} status="published" yearLabel={activeYear?.year_label}/></Card>}</div>;
  }
  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Export</h1>
        <p className="text-muted-foreground mt-1">Download the legacy recurring timetable as a 6-sheet Excel workbook.</p>
      </header>

      <Card className="p-6 space-y-4">
        {!ready && (
          <div className="text-sm text-muted-foreground p-6 text-center bg-muted/30 rounded">
            No timetable data yet. Generate one first.
          </div>
        )}
        {ready && (
          <>
            <div className="text-sm">
              <div><span className="text-muted-foreground">Year:</span> <strong>{activeYear!.year_label}</strong></div>
              <div><span className="text-muted-foreground">Total slots:</span> <strong>{slots.length}</strong></div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
              {["Class Timetable","Teacher Timetable","Day-wise","Remedial","Evening Study","Workload"].map((s) => (
                <div key={s} className="flex items-center gap-2"><FileSpreadsheet className="h-3.5 w-3.5" /> {s}</div>
              ))}
            </div>

            <Button onClick={handleExcel} size="lg" className="w-full">
              <Download className="h-4 w-4" /> Download Excel (.xlsx)
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}

