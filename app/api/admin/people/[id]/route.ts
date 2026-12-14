import { checked } from "@/lib/security/providerResult";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { auditAdminAction, failure, json, rejectCrossSite, requireSuperAdmin } from "@/lib/supabase/guard";

export const dynamic = "force-dynamic";

type Action = "deactivate" | "reactivate";
const ACTIONS: Action[] = ["deactivate", "reactivate"];

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  try {
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
    if (body?.action === "grant-admin" || body?.action === "revoke-admin") return json({ error: "use-workspace-management" }, 410);
    const action = body?.action as Action;
    if (!ACTIONS.includes(action)) return json({ error: "invalid-request" }, 400);

    const admin = supabaseAdmin();
    const { data: target } = await admin.from("profiles").select("id, is_super_admin").eq("id", id).maybeSingle();
    if (!target) return json({ error: "not-found" }, 404);
    if (target.is_super_admin) return json({ error: "forbidden" }, 403);
    if (id === guard.userId) return json({ error: "cannot-deactivate-self" }, 400);

    await auditAdminAction(guard.userId, `account-${action}`, id);
    if (action === "deactivate") {
      await checked(admin.from("profiles").update({ active: false }).eq("id", id));
      await checked(admin.auth.admin.updateUserById(id, { ban_duration: "876000h" }));
    } else {
      await checked(admin.auth.admin.updateUserById(id, { ban_duration: "none" }));
      await checked(admin.from("profiles").update({ active: true }).eq("id", id));
    }
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
