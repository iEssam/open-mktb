import { supabaseAdmin } from "@/lib/supabase/admin";
import { failure, isEmail, json, rejectCrossSite, siteOrigin } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";

export const dynamic = "force-dynamic";

type Invitation = { id: string; token: string; email: string; expiresAt: string };

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const s = await workspaceSession();
  if (!s) return json({ error: "unauthenticated" }, 401);
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { email?: unknown; role?: unknown } | null;
  if (!isEmail(body?.email)) return json({ error: "invalid-email" }, 400);
  const role = body.role === "admin" ? "admin" : "member";

  const { data, error } = await s.sb.rpc("create_workspace_invitation", { w: id, invite_email: body.email, invite_role: role });
  if (error || !data) return json({ error: "invitation-denied" }, 403);
  const inv = data as Invitation;

  try {
    const link = new URL("/auth/accept", siteOrigin(req));
    link.searchParams.set("workspace_token", inv.token);
    const admin = supabaseAdmin();
    const { data: existing, error: lookupError } = await admin.from("profiles").select("id").eq("email", inv.email).maybeSingle();
    if (lookupError) throw new Error("account lookup failed");
    if (!existing) {
      const generated = await admin.auth.admin.generateLink({ type: "invite", email: inv.email });
      if (generated.error || !generated.data.properties?.hashed_token) throw new Error("account invitation failed");
      link.searchParams.set("token_hash", generated.data.properties.hashed_token);
      link.searchParams.set("type", "invite");
    }
    return json({ link: link.toString(), expiresAt: inv.expiresAt });
  } catch (e) {
    await s.sb.rpc("revoke_workspace_invitation", { w: id, invitation_id: inv.id });
    return failure(e);
  }
}
