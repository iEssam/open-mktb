import { supabaseAdmin } from "@/lib/supabase/admin";
import { failure, json, requireSuperAdmin } from "@/lib/supabase/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  try {
    const { data, error } = await supabaseAdmin().from("profiles").select("id, email, full_name, cover, avatar, active, onboarded, is_super_admin, created_at").order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return json({ people: data });
  } catch (e) {
    return failure(e);
  }
}
