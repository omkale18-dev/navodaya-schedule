import { supabase } from "@/integrations/supabase/client";
import { queryOptions } from "@tanstack/react-query";

export const teachersQuery = queryOptions({
  queryKey: ["teachers"],
  queryFn: () =>
    (async () => {
      const { data, error } = await supabase.from("teachers").select("*").order("serial_no");
      if (error) throw error;
      return data;
    })(),
});

export const classesQuery = queryOptions({
  queryKey: ["classes"],
  queryFn: () =>
    (async () => {
      const { data, error } = await supabase.from("classes").select("*").eq("is_active", true).order("display_order");
      if (error) throw error;
      return data;
    })(),
});

export const subjectsQuery = queryOptions({
  queryKey: ["subjects"],
  queryFn: () =>
    (async () => {
      const { data, error } = await supabase.from("subjects").select("*").eq("is_active", true).order("name");
      if (error) throw error;
      return data;
    })(),
});

export const academicYearsQuery = queryOptions({
  queryKey: ["academic_years"],
  queryFn: () =>
    (async () => {
      const { data, error } = await supabase
        .from("academic_years")
        .select("*")
        .order("year_label", { ascending: false });
      if (error) throw error;
      return data;
    })(),
});

export const classSubjectsQuery = queryOptions({
  queryKey: ["class_subjects"],
  queryFn: () =>
    (async () => {
      const { data, error } = await supabase
        .from("class_subjects")
        .select("*")
        .order("class_id")
        .order("periods_per_week", { ascending: false });
      if (error) throw error;
      return data;
    })(),
});

export const slotsQuery = (academicYearId: string | null) =>
  queryOptions({
    queryKey: ["timetable_slots", academicYearId],
    enabled: !!academicYearId,
    queryFn: () =>
      (async () => {
        if (!academicYearId) return [];
        const { data, error } = await supabase
          .from("timetable_slots")
          .select("*")
          .eq("academic_year_id", academicYearId);
        if (error) throw error;
        return data;
      })(),
  });

export async function getOrCreateActiveYear(): Promise<string> {
  return (async () => {
    const { data: existing, error: readError } = await supabase
      .from("academic_years")
      .select("*")
      .eq("is_active", true)
      .maybeSingle();
    if (readError) throw readError;
    if (existing) return existing.id;
    const label = `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, "0")}`;
    const { data, error } = await supabase
      .from("academic_years")
      .insert({ year_label: label, is_active: true })
      .select()
      .single();
    if (error) throw error;
    return data.id;
  })();
}


export const publishedScheduleQuery = (yearId: string | null) =>
  queryOptions({
    queryKey: ["published-schedule", yearId],
    enabled: !!yearId,
    queryFn: async () => {
      if (!yearId) return null;
      const { data, error } = await supabase.rpc("get_published_schedule", { p_year: yearId });
      if (error) throw error;
      return data as unknown as import("./schedule-plan").PublishedSchedule | null;
    },
  });

export const scheduleVersionsQuery = (yearId: string | null) =>
  queryOptions({
    queryKey: ["schedule-versions", yearId],
    enabled: !!yearId,
    queryFn: async () => {
      if (!yearId) return [];
      const { data, error } = await supabase.from("schedule_versions")
        .select("id,status,horizon_start,horizon_end,created_at,published_at,master_revision,base_published_id")
        .eq("academic_year_id", yearId).order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data;
    },
  });

export async function readScheduleVersion(id: string) {
  const { data, error } = await supabase.from("schedule_versions").select("*").eq("id", id).single();
  if (error) throw error;
  return data as unknown as import("./schedule-plan").Draft & { master_revision: string; base_published_id: string | null };
}

