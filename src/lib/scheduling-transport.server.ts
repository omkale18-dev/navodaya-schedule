import type { Plan, SolveResult } from "./schedule-plan";

// Only trusted server-side environment supplies this URL/token. No browser
// code has access, and the optimizer has no Supabase credentials.
export async function requestSolve(plan: Plan): Promise<SolveResult> {
  const endpoint = process.env.SCHEDULER_URL;
  const token = process.env.SCHEDULER_TOKEN;
  if (!endpoint || !token || token.length < 32)
    throw new Error("Smart scheduler is not configured. Contact the administrator.");
  const url = new URL(endpoint);
  if ((url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
      url.username || url.password)
    throw new Error("The scheduling service requires HTTPS (or local development).");
  url.pathname = "/solve";
  url.search = "";
  url.hash = "";
  // Remove display labels and send only identifiers and planning fields.
  const snapshot: Plan = { ...plan, groups: plan.groups.map(({ label: _label, ...group }) => group) };
  // The school-wide recurring pattern is the expensive solve. Dated
  // operations keep their fixed lesson placements and shorter search budget.
  const routine = plan.planning_mode === "routine";
  const seconds = routine ? 180 : 45;
  const timeoutMs = routine ? 210_000 : 55_000;
  const response = await fetch(url.toString(), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ snapshot, seconds }),
  });
  if (!response.ok) {
    if ([400, 413, 422, 503].includes(response.status)) {
      const error = await response.json().catch(() => null) as { message?: string } | null;
      throw new Error(error?.message?.slice(0, 500) ?? "Scheduling service rejected the request.");
    }
    throw new Error("Scheduling service is unavailable. Existing timetable unchanged.");
  }
  const raw = await response.text();
  if (raw.length > 5_000_000) throw new Error("Oversized scheduling response.");
  const result = JSON.parse(raw) as SolveResult;
  if (!result || typeof result.status !== "string" || !Array.isArray(result.assignments) ||
    !Array.isArray(result.weekly_off)) throw new Error("Invalid solver response.");
  if (["OPTIMAL", "FEASIBLE"].includes(result.status)) {
    if (!result.assignments.length || !result.workload || typeof result.workload !== "object")
      throw new Error("Incomplete solver response.");
    const activities = new Set(plan.activities.map(a => a.id));
    const activeTeachers = new Set(plan.teachers.filter(t => t.active).map(t => t.id));
    if (result.assignments.some(a => !activities.has(a.activity) || !activeTeachers.has(a.teacher)))
      throw new Error("Solver response has unknown references.");
  }
  return result;
}
