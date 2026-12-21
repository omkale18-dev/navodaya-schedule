import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { makePlan, validatePlan, type MasterSnapshot, type Plan, type SolveResult } from "./schedule-plan";

import { DEFAULT_BELLS, reuseWeek } from "./plan-editor";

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
    return { year: uuid(d.year), monday: inputText(d.monday, 10), reusePublished: d.reusePublished === true };
  })
  .handler(async ({ data, context }) => {
    const master = await masterFor(context, data.year);
    if (data.reusePublished) {
      if (!master.published_id) throw new Error("Publish a schedule before reusing its setup.");
      const { data: saved, error } = await context.supabase.from("schedule_versions").select("snapshot,result,master_revision").eq("id", master.published_id).eq("academic_year_id", data.year).eq("status", "published").single();
      if (error || !saved) throw new Error("Published setup unavailable.");
      if (saved.master_revision !== master.revision) throw new Error("School records have changed. Prepare from current records instead.");
      const plan = reuseWeek(saved.snapshot as unknown as Plan, saved.result as unknown as SolveResult, data.monday);
      return { plan, warnings: ["Reused reviewed setup; confirm staff leave, calendar and any week-specific teacher restrictions. Old assignment and weekly-off locks were cleared."], revision: master.revision, publishedId: master.published_id };
    }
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
    result.activity_labels = Object.fromEntries(plan.activities.filter(a => a.label).map(a => [a.id, a.label!]));
    result.subject_labels = Object.fromEntries(master.data.subjects.map(s => [s.id, s.name]));
    result.report_metadata = {
      calendar: plan.calendar.map(({id,teaching,holiday_duty})=>({id,teaching,holiday_duty})),
      groups: plan.groups.map(({id,class_id,band})=>({id,class_id,band})),
      classes: master.data.classes.map(({id,name,display_order})=>({id,name,display_order})),
      teachers: master.data.teachers.map(({id,code,full_name,designation})=>({id,code,full_name,designation})),
      periods: plan.periods ?? DEFAULT_BELLS,
    };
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

// Optional technical import: validate before allowing imported data into the editor.
export const reviewImportedPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = object(data);
    return {year: uuid(d.year), planText: inputText(d.planText, 1_800_000),
      revision: inputText(d.revision, 32), publishedId: d.publishedId === null ? null : uuid(d.publishedId)};
  })
  .handler(async ({data, context}) => {
    const master = await masterFor(context, data.year);
    if (master.revision !== data.revision || master.published_id !== data.publishedId)
      throw new Error("School records or published version changed. Prepare a fresh plan.");
    return validatePlan(JSON.parse(data.planText), master.data);
  });
