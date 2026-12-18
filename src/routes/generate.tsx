import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import {
  classesQuery,
  teachersQuery,
  subjectsQuery,
  classSubjectsQuery,
  getOrCreateActiveYear,
} from "@/lib/queries";
import {
  generateTimetable,
  type ClassRow,
  type ClassSubject,
  type Subject,
  type Teacher,
} from "@/lib/generator";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Wand2, CheckCircle2, AlertTriangle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/generate")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(teachersQuery);
    context.queryClient.ensureQueryData(subjectsQuery);
    context.queryClient.ensureQueryData(classSubjectsQuery);
  },
  component: GeneratePage,
});

function GeneratePage() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const { data: classSubjects } = useSuspenseQuery(classSubjectsQuery);
  const qc = useQueryClient();

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<null | {
    placed: number;
    unassigned: number;
    log: string[];
    yearId: string;
  }>(null);

  async function run() {
    setRunning(true);
    setProgress(10);
    setResult(null);
    try {
      if (
        classSubjects.some(
          (row) =>
            Array.isArray(row.allocations) &&
            (row.allocations.length > 1 ||
              row.allocations.some(
                (a) => a && typeof a === "object" && "parallel_group" in a && a.parallel_group,
              )),
        )
      ) {
        throw new Error(
          "Imported shared-teacher or parallel assignments are saved. Generation for these rules requires the Phase 4 scheduling engine.",
        );
      }
      const yearId = await getOrCreateActiveYear();
      setProgress(25);
      // Run generator in microtask so UI can paint
      await new Promise((r) => setTimeout(r, 50));
      const out = generateTimetable(
        classes as ClassRow[],
        teachers as Teacher[],
        subjects as Subject[],
        {
          seed: Date.now() & 0xffff,
          attempts: 30,
          classSubjects: classSubjects as ClassSubject[],
        },
      );
      setProgress(60);

      // Wipe existing slots for this year
      await supabase.from("timetable_slots").delete().eq("academic_year_id", yearId);
      setProgress(75);

      // Insert in chunks
      const rows = out.slots.map((s) => ({
        academic_year_id: yearId,
        class_id: s.class_id || null,
        day: s.day,
        period_number: s.period_number,
        subject_id: s.subject_id,
        teacher_id: s.teacher_id,
        slot_type: s.slot_type,
        is_break: s.is_break,
        notes: s.notes ?? null,
        parallel_teacher_id: s.parallel_teacher_id ?? null,
      }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await supabase.from("timetable_slots").insert(rows.slice(i, i + 200));
        if (error) throw error;
      }
      await supabase
        .from("academic_years")
        .update({ generated_date: new Date().toISOString() })
        .eq("id", yearId);

      // Refresh workload tracker
      await supabase.from("workload_tracker").delete().eq("academic_year_id", yearId);
      const wl = Object.entries(out.workload).map(([teacher_id, w]) => ({
        academic_year_id: yearId,
        teacher_id,
        main_used: w.main,
        remedial_used: w.remedial,
        evening_used: w.evening,
      }));
      if (wl.length) await supabase.from("workload_tracker").insert(wl);

      setProgress(100);
      setResult({
        placed: out.slots.filter((s) => s.slot_type === "main").length,
        unassigned: out.unassigned.length,
        log: out.log,
        yearId,
      });
      qc.invalidateQueries();
      toast.success("Timetable generated");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Generation failed");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Generate Timetable</h1>
        <p className="text-muted-foreground mt-1">
          Constraint-based scheduler with conflict resolution
        </p>
      </header>

      <Card className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <div className="text-muted-foreground">Classes</div>
            <div className="text-2xl font-semibold">{classes.length}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Teachers</div>
            <div className="text-2xl font-semibold">{teachers.length}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Subjects</div>
            <div className="text-2xl font-semibold">{subjects.length}</div>
          </div>
          <div>
            <div className="text-muted-foreground">Mappings</div>
            <div className="text-2xl font-semibold">{classSubjects.length}</div>
          </div>
        </div>

        <Button onClick={run} disabled={running} size="lg" className="w-full">
          <Wand2 className="h-4 w-4" /> {running ? "Generating..." : "Generate Timetable"}
        </Button>

        {running && <Progress value={progress} />}

        {result && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              Placed <strong>{result.placed}</strong> main periods.
            </div>
            {result.unassigned > 0 && (
              <div className="flex items-center gap-2 text-sm text-amber-600">
                <AlertTriangle className="h-4 w-4" />
                {result.unassigned} slots could not be assigned.
              </div>
            )}
            {result.log.length > 0 && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Log ({result.log.length})</summary>
                <ul className="mt-2 space-y-1 pl-4 list-disc">
                  {result.log.slice(0, 50).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
