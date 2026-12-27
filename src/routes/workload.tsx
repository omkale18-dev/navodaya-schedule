import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { teachersQuery, academicYearsQuery, publishedScheduleQuery, slotsQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { ScheduleWorkload, ScheduleDownload } from "@/components/ScheduleReport";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/workload")({
  loader: async ({ context }) => { await Promise.all([context.queryClient.ensureQueryData(teachersQuery),context.queryClient.ensureQueryData(academicYearsQuery)]); },
  component: WorkloadPage,
});

function Bar({ used, max, label }: { used: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0;
  const color = pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-success";
  return (
    <div>
      <div className="flex justify-between text-xs text-muted-foreground mb-1">
        <span>{label}</span>
        <span className="tabular-nums">{used}/{max}</span>
      </div>
      <div className="h-1.5 bg-muted rounded overflow-hidden">
        <div className={cn("h-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function WorkloadPage() {
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const active = years.find(y=>y.is_active) ?? years[0];
  const published = useQuery(publishedScheduleQuery(active?.id ?? null));
  const legacy = useQuery(slotsQuery(active?.id ?? null));
  if (active && published.isPending) return <div className="p-8">Loading published workload…</div>;
  if (published.isError) return <div className="p-8 text-destructive">Published workload could not be loaded.</div>;
  if (published.data) {
    const v = published.data;
    return <div className="p-8 max-w-7xl mx-auto space-y-4"><div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-3xl font-semibold">Workload & reports</h1><p className="text-muted-foreground">{v.result.schedule_kind==="routine"?"Regular weekly teaching load (not actual dated attendance)":v.horizon_start+" – "+v.horizon_end+" · Includes dated cover and substitutions"}</p></div>
      <ScheduleDownload result={v.result} start={v.horizon_start} end={v.horizon_end} status="published" yearLabel={active?.year_label}/></div><ScheduleWorkload result={v.result}/></div>;
  }
  if (active && legacy.isPending) return <div className="p-8">Loading legacy workload…</div>;
  if (legacy.isError) return <div className="p-8 text-destructive">Workload could not be loaded.</div>;
  const counts = new Map<string, {main:number;remedial:number;evening:number}>();
  for(const s of legacy.data??[]) {
    if(s.is_break) continue;
    for(const id of new Set([s.teacher_id,s.parallel_teacher_id])) if(id) {
      const w = counts.get(id)??{main:0,remedial:0,evening:0};
      w[s.slot_type]++; counts.set(id,w);
    }
  }
  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Workload Dashboard</h1>
        <p className="text-muted-foreground mt-1">
          Legacy recurring timetable workload (actual saved assignments).
        </p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {teachers.map((t) => (
          <Card key={t.id} className="p-4 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-mono text-xs text-muted-foreground">{t.code}</div>
                <div className="font-semibold leading-tight">{t.full_name}</div>
                <div className="text-xs text-muted-foreground">{t.designation}</div>
              </div>
            </div>
            <Bar used={counts.get(t.id)?.main??0} max={t.max_main_periods} label="Main periods" />
            <Bar used={counts.get(t.id)?.remedial??0} max={t.max_remedial} label="Remedial" />
            <Bar used={counts.get(t.id)?.evening??0} max={t.max_evening} label="Evening" />
          </Card>
        ))}
      </div>
    </div>
  );
}

