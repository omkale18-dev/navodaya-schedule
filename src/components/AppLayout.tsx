import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { LayoutDashboard, Users, BookOpen, GraduationCap, Activity, Wand2, Calendar, Download } from "lucide-react";
import { cn } from "@/lib/utils";

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/teachers", label: "Teachers", icon: Users },
  { to: "/classes", label: "Classes", icon: GraduationCap },
  { to: "/subjects", label: "Subjects", icon: BookOpen },
  { to: "/workload", label: "Workload", icon: Activity },
  { to: "/generate", label: "Generate", icon: Wand2 },
  { to: "/timetable", label: "Timetable", icon: Calendar },
  { to: "/export", label: "Export", icon: Download },
];

export function AppLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="w-64 shrink-0 bg-sidebar text-sidebar-foreground flex flex-col border-r border-sidebar-border">
        <div className="p-5 border-b border-sidebar-border">
          <div className="text-xs uppercase tracking-wider text-sidebar-foreground/60">PM Shri School</div>
          <div className="text-base font-semibold leading-tight mt-1">JNV Satara</div>
          <div className="text-xs text-sidebar-foreground/60 mt-0.5">Timetable Generator</div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {nav.map((n) => {
            const active = path === n.to;
            const Icon = n.icon;
            return (
              <Link
                key={n.to}
                to={n.to}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="h-4 w-4" />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t border-sidebar-border text-xs text-sidebar-foreground/50">
          v1.0 · Phase 1
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
