import { exceedsTextLimit } from "@/lib/inputLimits";
import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { codeOf, reasonOf } from "@/lib/errors";

export const dynamic = "force-dynamic";

type Body =
  | { action: "rename"; name: string }
  | { action: "member"; userId: string; role?: string | null; remove?: boolean }
  | { action: "revoke"; invitationId: string };

const isString = (v: unknown): v is string => typeof v === "string";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const s = await workspaceSession();
  if (!s) return json({ error: "unauthenticated" }, 401);
  const { id } = await ctx.params;
  if (!s.workspaces.some((w) => w.id === id)) return json({ error: "forbidden" }, 403);
  const b = (await req.json().catch(() => null)) as Partial<Body> | null;

  let call;
  if (b?.action === "rename" && isString(b.name)) {
    if (!b.name.trim() || exceedsTextLimit("workspaceName", b.name.trim())) return json({ error: "invalid-name" }, 400);
    call = s.sb.rpc("rename_workspace", { w: id, workspace_name: b.name });
  } else if (b?.action === "member" && isString(b.userId)) call = s.sb.rpc("manage_workspace_member", { w: id, target: b.userId, new_role: b.role ?? null, remove_member: b.remove === true });
  else if (b?.action === "revoke" && isString(b.invitationId)) call = s.sb.rpc("revoke_workspace_invitation", { w: id, invitation_id: b.invitationId });
  else return json({ error: "invalid-request" }, 400);

  const { error } = await call;
  if (!error) return json({ ok: true });
  const code = codeOf(error);
  if (reasonOf(error) === "last_owner") return json({ error: "last-owner" }, 409);
  if (code === "42501") return json({ error: "operation-denied" }, 403);
  if (code?.startsWith("22")) return json({ error: "invalid-request" }, 400);
  return json({ error: "operation-failed" }, 503);
}
