import { supabase } from "@/integrations/supabase/client";

export async function getSchoolAccess() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) return null;
  const { data: role, error: roleError } = await supabase.rpc("school_role");
  if (roleError)
    throw new Error("Cannot verify school access. Check the database connection and migrations.");
  if (role !== "admin" && role !== "staff") return null;
  return { role, email: data.session.user.email };
}
