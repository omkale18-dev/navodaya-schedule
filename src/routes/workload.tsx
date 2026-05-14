import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { teachersQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/workload")({
  loader: ({ context }) => context.queryClient.ensureQueryData(teachersQuery),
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
  // Phase 1: workload tracker not populated yet; show capacity (0 used).
  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Workload Dashboard</h1>
        <p className="text-muted-foreground mt-1">
          Capacity overview. Live usage will populate after generation (Phase 2).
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
            <Bar used={0} max={t.max_main_periods} label="Main periods" />
            <Bar used={0} max={t.max_remedial} label="Remedial" />
            <Bar used={0} max={t.max_evening} label="Evening" />
          </Card>
        ))}
      </div>
    </div>
  );
}
