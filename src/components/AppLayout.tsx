import { Link, Outlet, useRouterState, useRouteContext, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuItem } from "@/components/ui/dropdown-menu";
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
  Menu,
  X,
  CalendarDays,
  ChevronDown,
  CircleUserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";

const nav = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/teachers", label: "Teachers", icon: Users },
  { to: "/classes", label: "Classes", icon: GraduationCap },
  { to: "/subjects", label: "Subjects", icon: BookOpen },
  { to: "/import", label: "School setup", icon: UploadCloud },
  { to: "/generate", label: "Generate timetable", icon: Wand2 },
  { to: "/timetable", label: "Regular timetable", icon: Calendar },
  { to: "/operations", label: "Monthly duties", icon: ClipboardList },
  { to: "/workload", label: "Reports", icon: Activity },
];

export function AppLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { access } = useRouteContext({ from: "__root__" });
  const [menuOpen, setMenuOpen] = useState(false);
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
  useEffect(() => { setMenuOpen(false); }, [path]);
  if (["/login", "/reset-password"].includes(path)) return <Outlet />;
  async function signOut() {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) toast.error(error.message);
  }
  const visible = nav.filter(n => access?.role === "admin" || ["/", "/workload", "/timetable", "/export"].includes(n.to));
  return (
    <div className="school-shell min-h-screen bg-background p-3 md:p-5">
      <a href="#school-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">Skip to content</a>
      <header className="school-topbar mx-auto mb-4 flex max-w-[112rem] items-center justify-between gap-3 px-1 py-1">
        <Link to="/" className="flex items-center gap-3 min-w-0">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><CalendarDays className="size-6" aria-hidden="true"/></span>
          <span className="min-w-0"><span className="block text-[1.17rem] font-semibold leading-tight">PM SHRI SCHOOL JNV SATARA</span><span className="block text-xs text-muted-foreground">Timetable management</span></span>
        </Link>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="shrink-0 gap-2" aria-label="Account menu">
                <CircleUserRound className="size-5 text-primary" aria-hidden="true"/>
                <span className="hidden sm:inline capitalize">{access?.role ?? "Account"}</span>
                <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true"/>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-64 max-w-[calc(100vw_-_2rem)]">
              <DropdownMenuLabel className="space-y-1">
                <span className="block capitalize">{access?.role ?? "Account"}</span>
                <span className="block break-all text-xs font-normal text-muted-foreground">{access?.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator/>
              <DropdownMenuItem className="cursor-pointer gap-2" onSelect={()=>{void signOut();}}>
                <LogOut className="size-4" aria-hidden="true"/>Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" className="md:hidden" onClick={()=>setMenuOpen(v=>!v)} aria-label={menuOpen?"Close navigation":"Open navigation"} aria-expanded={menuOpen} aria-controls="school-navigation">{menuOpen?<X/>:<Menu/>} Menu</Button>
        </div>
      </header>
      <div className="mx-auto flex max-w-[112rem] items-start gap-5">
        <aside id="school-navigation" className={cn("school-navigation w-full md:w-60 shrink-0 rounded-2xl border border-sidebar-border bg-sidebar text-sidebar-foreground p-3 shadow-sm md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto",menuOpen?"absolute left-3 right-3 top-[5rem] z-40 w-auto md:static md:w-60":"hidden md:block")}>
          <nav aria-label="Main navigation" className="space-y-1">
            {visible.map((n)=>{
              const active=path===n.to, Icon=n.icon;
              return <Link key={n.to} to={n.to} onClick={()=>setMenuOpen(false)} aria-current={active?"page":undefined} className={cn("flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",active?"bg-sidebar-primary text-sidebar-primary-foreground font-semibold":"text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground")}>
                <Icon className="size-[18px] shrink-0" aria-hidden="true"/>{n.label}
              </Link>;
            })}
          </nav>
        </aside>
        <main id="school-content" className="school-main min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
