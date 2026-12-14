import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { isUuid } from "@/lib/domain/ids";
import { saveConnection } from "@/lib/integrations/server/connections";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const { id } = await ctx.params;
  if (!isUuid(id)) return json({ error: "invalid-connection" }, 400);
  const { data: existing } = await session.sb.from("integration_connections").select("*").eq("id", id).maybeSingle();
  if (!existing) return json({ error: "connection-not-found" }, 404);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "invalid-request" }, 400);
  return saveConnection(session.sb, body, existing);
}
