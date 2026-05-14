import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { classesQuery, teachersQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/classes")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(teachersQuery);
  },
  component: ClassesPage,
});

const groupColor: Record<string, string> = {
  Junior: "bg-blue-100 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
  Middle: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  Senior: "bg-purple-100 text-purple-900 dark:bg-purple-950/40 dark:text-purple-200",
};

function ClassesPage() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const teacherById = new Map(teachers.map((t) => [t.id, t]));

  const grouped = ["Junior", "Middle", "Senior"].map((g) => ({
    group: g,
    items: classes.filter((c) => c.group_type === g),
  }));

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">Classes</h1>
        <p className="text-muted-foreground mt-1">{classes.length} classes across 3 groups</p>
      </header>

      <div className="space-y-6">
        {grouped.map(({ group, items }) => (
          <div key={group}>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">{group} ({items.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((c) => {
                const ct = c.class_teacher_id ? teacherById.get(c.class_teacher_id) : null;
                return (
                  <Card key={c.id} className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div className="text-lg font-semibold">{c.name}</div>
                      <Badge className={groupColor[c.group_type]} variant="secondary">{c.group_type}</Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      <div>Stream: {c.stream}</div>
                      <div>Teacher: {ct?.code ?? "—"}</div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
