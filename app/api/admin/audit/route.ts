import { supabaseAdmin } from "@/lib/supabase/admin";
import { failure, json, requireSuperAdmin } from "@/lib/supabase/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  try {
    const { data, error } = await supabaseAdmin().rpc("read_admin_audit" as never, { p_limit: 100 } as never);
    if (error) throw new Error(error.message);
    return json({ entries: data });
  } catch (e) {
    return failure(e);
  }
}
