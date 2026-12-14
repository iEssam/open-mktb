import { commitDirectoryRequest } from "@/lib/security/directoryCommit";
import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { supabaseServer } from "@/lib/supabase/server";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return json({ error: "unauthenticated" }, 401);
  const { data: profile } = await supabase.from("profiles").select("active, onboarded").eq("id", data.user.id).maybeSingle();
  if (!profile?.active || !profile.onboarded) return json({error:"forbidden"},403);
  return commitDirectoryRequest(req, data.user.id);
}
