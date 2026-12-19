import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { teachersQuery, classesQuery, academicYearsQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Users, GraduationCap, Calendar, AlertCircle } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(teachersQuery);
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(academicYearsQuery);
  },
  component: Dashboard,
});

function Dashboard() {
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const active = years.find((y) => y.is_active) ?? years[0];

  const stats = [
    { label: "Teachers", value: teachers.length, icon: Users, to: "/teachers" },
    { label: "Classes", value: classes.length, icon: GraduationCap, to: "/classes" },
    { label: "Academic Year", value: active?.year_label ?? "—", icon: Calendar, to: "/generate" },
    { label: "Last Published / Generated", value: active?.generated_date ? new Date(active.generated_date).toLocaleDateString() : "Never", icon: AlertCircle, to: "/generate" },
  ];

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground mt-1">
          PM Shri School Jawahar Navodaya Vidyalaya, Satara · Academic Year {active?.year_label}
        </p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map((s) => (
          <Link key={s.label} to={s.to}>
            <Card className="p-5 hover:shadow-md transition-shadow cursor-pointer">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-sm text-muted-foreground">{s.label}</div>
                  <div className="text-2xl font-semibold mt-1">{s.value}</div>
                </div>
                <s.icon className="h-5 w-5 text-primary" />
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-6">
          <h2 className="font-semibold mb-2">Quick Start</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Review your data, then generate the timetable.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/teachers">Teachers</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to="/classes">Classes</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to="/subjects">Subjects</Link></Button>
            <Button asChild size="sm"><Link to="/generate">Generate</Link></Button>
          </div>
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold mb-2">Status</h2>
          <ul className="text-sm space-y-1.5 text-muted-foreground">
            <li>✓ {teachers.length} teachers loaded</li>
            <li>✓ {classes.length} classes configured</li>
            <li>✓ Smart schedule draft and review workflow</li>
            <li>✓ Excel export and workload reports</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

