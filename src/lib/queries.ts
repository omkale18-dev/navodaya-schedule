import { supabase } from "@/integrations/supabase/client";
import { queryOptions } from "@tanstack/react-query";

export const teachersQuery = queryOptions({
  queryKey: ["teachers"],
  queryFn: async () => {
    const { data, error } = await supabase.from("teachers").select("*").order("serial_no");
    if (error) throw error;
    return data;
  },
});

export const classesQuery = queryOptions({
  queryKey: ["classes"],
  queryFn: async () => {
    const { data, error } = await supabase.from("classes").select("*").order("display_order");
    if (error) throw error;
    return data;
  },
});

export const subjectsQuery = queryOptions({
  queryKey: ["subjects"],
  queryFn: async () => {
    const { data, error } = await supabase.from("subjects").select("*").order("name");
    if (error) throw error;
    return data;
  },
});

export const academicYearsQuery = queryOptions({
  queryKey: ["academic_years"],
  queryFn: async () => {
    const { data, error } = await supabase.from("academic_years").select("*").order("year_label", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const classSubjectsQuery = queryOptions({
  queryKey: ["class_subjects"],
  queryFn: async () => {
    const { data, error } = await supabase.from("class_subjects").select("*");
    if (error) throw error;
    return data;
  },
});
