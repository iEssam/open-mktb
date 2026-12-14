import { supabaseAdmin } from "@/lib/supabase/admin";
import { acceptLink, auditAdminAction, failure, json, rejectCrossSite, requireSuperAdmin } from "@/lib/supabase/guard";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json().catch(() => null)) as { userId?: unknown } | null;
    if (!body || typeof body.userId !== "string") return json({ error: "invalid-request" }, 400);

    const admin = supabaseAdmin();
    const { data: target } = await admin.from("profiles").select("email, active").eq("id", body.userId).maybeSingle();
    if (!target || !target.active) return json({ error: "not-found" }, 404);
    await auditAdminAction(guard.userId, "recovery-link", body.userId);
    const gen = await admin.auth.admin.generateLink({ type: "recovery", email: target.email });
    if (gen.error || !gen.data.properties?.hashed_token) throw gen.error ?? new Error("link generation failed");
    return json({ link: acceptLink(req, gen.data.properties.hashed_token, "recovery") });
  } catch (e) {
    return failure(e);
  }
}
