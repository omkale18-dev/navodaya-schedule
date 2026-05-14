import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { subjectsQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/subjects")({
  loader: ({ context }) => context.queryClient.ensureQueryData(subjectsQuery),
  component: SubjectsPage,
});

const typeColor: Record<string, string> = {
  Core: "bg-blue-100 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
  Special: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  Parallel: "bg-purple-100 text-purple-900 dark:bg-purple-950/40 dark:text-purple-200",
};

function SubjectsPage() {
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const groups = ["Core", "Special", "Parallel"];
  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Subjects</h1>
        <p className="text-muted-foreground mt-1">{subjects.length} subjects in catalog</p>
      </header>

      <div className="space-y-6">
        {groups.map((g) => {
          const items = subjects.filter((s) => s.subject_type === g);
          return (
            <div key={g}>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">{g} ({items.length})</h2>
              <Card className="overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left">
                    <tr>
                      <th className="px-3 py-2">Subject</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Parallel</th>
                      <th className="px-3 py-2">Applicable Groups</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr key={s.id} className="border-t">
                        <td className="px-3 py-2 font-medium">{s.name}</td>
                        <td className="px-3 py-2"><Badge className={typeColor[s.subject_type]} variant="secondary">{s.subject_type}</Badge></td>
                        <td className="px-3 py-2 text-muted-foreground">{s.is_parallel ? "Yes" : "—"}</td>
                        <td className="px-3 py-2 text-muted-foreground">{(s.applicable_groups ?? []).join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          );
        })}
      </div>
    </div>
  );
}
