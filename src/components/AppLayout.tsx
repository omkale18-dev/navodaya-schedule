import { Link, Outlet, useRouterState, useRouteContext, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  LayoutDashboard,
  Users,
  BookOpen,
  GraduationCap,
  Activity,
  Wand2,
  Calendar,
  ClipboardList,
  UploadCloud,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/teachers", label: "Teachers", icon: Users },
  { to: "/classes", label: "Classes", icon: GraduationCap },
  { to: "/subjects", label: "Subjects", icon: BookOpen },
  { to: "/import", label: "Import & school setup", icon: UploadCloud },
  { to: "/generate", label: "Generate schedules", icon: Wand2 },
  { to: "/timetable", label: "Regular timetable", icon: Calendar },
  { to: "/operations", label: "Monthly duties & cover", icon: ClipboardList },
  { to: "/workload", label: "Workload & reports", icon: Activity },
];

export function AppLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { access } = useRouteContext({ from: "__root__" });
  const qc = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        void router.navigate({ to: "/reset-password" });
      }
      if (event === "SIGNED_OUT") {
        qc.clear();
        if (!["/login", "/reset-password"].includes(window.location.pathname))
          window.location.assign("/login");
      }
    });
    return () => data.subscription.unsubscribe();
  }, [qc, router]);
  if (["/login", "/reset-password"].includes(path)) return <Outlet />;
  async function signOut() {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) toast.error(error.message);
  }
  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className="w-64 shrink-0 bg-sidebar text-sidebar-foreground flex flex-col border-r border-sidebar-border">
        <div className="p-5 border-b border-sidebar-border">
          <div className="text-xs uppercase tracking-wider text-sidebar-foreground/60">
            PM Shri School
          </div>
          <div className="text-base font-semibold leading-tight mt-1">JNV Satara</div>
          <div className="text-xs text-sidebar-foreground/60 mt-0.5">Timetable Generator</div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {nav
            .filter(
              (n) =>
                access?.role === "admin" ||
                ["/", "/workload", "/timetable", "/export"].includes(n.to),
            )
            .map((n) => {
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
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {n.label}
                </Link>
              );
            })}
        </nav>
        <div className="p-4 border-t border-sidebar-border text-xs text-sidebar-foreground/50">
          <p className="break-all mb-2">{access?.email}</p>
          <p className="capitalize mb-2">{access?.role}</p>
          <Button variant="outline" size="sm" onClick={signOut}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}

