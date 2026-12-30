import type { Plan, SolveResult } from "./schedule-plan";

// Only trusted server-side environment supplies this URL/token. No browser
// code has access, and the optimizer has no Supabase credentials.
export async function requestSolve(plan: Plan, options?: { strictProbe?: boolean }): Promise<SolveResult> {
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
  const operations = plan.planning_mode === "operations";
  const seconds = routine ? 180 : operations ? (options?.strictProbe ? 25 : 120) : 45;
  const timeoutMs = routine ? 270_000 : operations ? (options?.strictProbe ? 115_000 : 210_000) : 90_000;
  const signal=AbortSignal.timeout(timeoutMs);
  let response: Response;
  let raw: string;
  try {
  response = await fetch(url.toString(), {
    method: "POST", redirect: "error", signal,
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
  raw = await response.text();
  } catch (error) {
    if(signal.aborted || (error instanceof Error && ["TimeoutError","AbortError"].includes(error.name)))throw Error("Optimizer request exceeded its time limit ("+Math.round(timeoutMs/1000)+" seconds). No verified result was received.");
    if(error instanceof TypeError)throw Error("Could not connect to the optimizer. Check that the Python service is running and the configured URL is correct.");
    throw error;
  }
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
