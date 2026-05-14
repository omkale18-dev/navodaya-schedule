import { createFileRoute } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/timetable")({ component: TimetablePage });

function TimetablePage() {
  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">View Timetable</h1>
        <p className="text-muted-foreground mt-1">Class-wise, Teacher-wise, Day-wise views</p>
      </header>
      <Card className="p-8 text-center text-muted-foreground">
        Available after Phase 2 generation.
      </Card>
    </div>
  );
}
