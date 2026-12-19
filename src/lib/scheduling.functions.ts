import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { makePlan, validatePlan, type MasterSnapshot } from "./schedule-plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(x: unknown) {
  if (typeof x !== "string" || !UUID.test(x)) throw new Error("Invalid record ID");
  return x;
}
function object(data: unknown) {
  if (!data || typeof data !== "object") throw new Error("Invalid request");
  return data as Record<string, unknown>;
}
function inputText(x: unknown, limit: number) {
  if (typeof x !== "string" || x.length > limit) throw new Error("Invalid request text");
  return x;
}
type AuthContext = { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };

async function requireAdmin(context: AuthContext) {
  const { data, error } = await context.supabase.rpc("school_role");
  if (error || data !== "admin") throw new Error("Administrator access required.");
}

async function masterFor(context: AuthContext, year: string) {
  await requireAdmin(context);
  const { data, error } = await context.supabase.rpc("get_schedule_master", { p_year: year });
  if (error || !data) throw new Error(error?.message ?? "School directory unavailable.");
  return data as unknown as MasterSnapshot;
}

export const prepareSchedulePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    return { year: uuid(d.year), monday: inputText(d.monday, 10) };
  })
  .handler(async ({ data, context }) => {
    const master = await masterFor(context, data.year);
    return { ...makePlan(master.data, data.monday), revision: master.revision,
      publishedId: master.published_id };
  });

export const generateScheduleDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    if (d.reviewed !== true) throw new Error("Review the planning inputs before generating.");
    return { year: uuid(d.year), planText: inputText(d.planText, 1_800_000),
      revision: inputText(d.revision, 32), publishedId: d.publishedId === null ? null : uuid(d.publishedId) };
  })
  .handler(async ({ data, context }) => {
    const master = await masterFor(context, data.year);
    if (master.revision !== data.revision || master.published_id !== data.publishedId)
      throw new Error("School data or the published schedule changed. Prepare a fresh plan.");
    const plan = validatePlan(JSON.parse(data.planText), master.data);
    const { requestSolve } = await import("./scheduling-transport.server");
    const result = await requestSolve(plan);
    if (!["OPTIMAL", "FEASIBLE"].includes(result.status)) {
      return { id: null, result, message: result.message ?? "No verified schedule was found. Existing timetable unchanged." };
    }
    // Labels are historical display metadata, not optimization inputs.
    result.group_labels = Object.fromEntries(plan.groups.map(g => [g.id, g.label ?? g.class_id]));
    result.teacher_labels = Object.fromEntries(master.data.teachers.map(t => [t.id, t.code + " — " + t.full_name]));
    result.subject_labels = Object.fromEntries(master.data.subjects.map(s => [s.id, s.name]));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: id, error } = await supabaseAdmin.rpc("save_schedule_draft", {
      p_year: data.year, p_actor: context.userId, p_revision: master.revision, p_previous: master.published_id,
      p_snapshot: plan as unknown as Json, p_result: result as unknown as Json,
    });
    if (error || !id) throw new Error(error?.message ?? "Could not save the draft. The published schedule is unchanged.");
    return { id, result, message: "Verified draft saved." };
  });

export const publishScheduleDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => ({ id: uuid(object(data).id) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: version, error } = await supabaseAdmin.rpc("publish_schedule_draft", {
      p_version: data.id, p_actor: context.userId,
    });
    if (error || !version) throw new Error(error?.message ?? "Could not publish draft.");
    return { id: version };
  });
