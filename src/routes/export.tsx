import { createFileRoute } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/export")({ component: ExportPage });

function ExportPage() {
  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Export</h1>
        <p className="text-muted-foreground mt-1">Excel (.xlsx) and PDF — exact 6-sheet format</p>
      </header>
      <Card className="p-8 text-center text-muted-foreground">
        Available after Phase 2 generation.
      </Card>
    </div>
  );
}
