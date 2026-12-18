import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { classesQuery, teachersQuery, subjectsQuery, slotsQuery, academicYearsQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download, FileSpreadsheet } from "lucide-react";
import { exportTimetableXlsx, downloadBlob } from "@/lib/exporter";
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

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Export</h1>
        <p className="text-muted-foreground mt-1">Download the timetable as a 6-sheet Excel workbook.</p>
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
