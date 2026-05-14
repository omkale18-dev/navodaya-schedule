import { createFileRoute } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Wand2 } from "lucide-react";

export const Route = createFileRoute("/generate")({ component: GeneratePage });

function GeneratePage() {
  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Generate Timetable</h1>
        <p className="text-muted-foreground mt-1">Constraint-based backtracking generator</p>
      </header>
      <Card className="p-8 text-center">
        <Wand2 className="h-10 w-10 mx-auto text-primary mb-3" />
        <h2 className="font-semibold text-lg">Phase 2 — Coming Next</h2>
        <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
          The generator engine (pre-assignment, backtracking, conflict checking, remedial &amp; evening study scheduling)
          will be built next. All teacher, class, and subject data is ready.
        </p>
      </Card>
    </div>
  );
}
