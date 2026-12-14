import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { isUuid } from "@/lib/domain/ids";
import { integrationConfigured } from "@/lib/integrations/server/secrets";
import { saveConnection } from "@/lib/integrations/server/connections";

export async function GET(req: Request) {
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const project = new URL(req.url).searchParams.get("projectId");
  if (!isUuid(project)) return json({ error: "invalid-project" }, 400);
  const { data, error } = await session.sb.from("integration_connections").select("*").eq("project_id", project).order("created_at");
  return error ? json({ error: "integrations-unavailable" }, 503) : json({ connections: data ?? [], configured: integrationConfigured() });
}
export async function POST(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "invalid-request" }, 400);
  return saveConnection(session.sb, body);
}
