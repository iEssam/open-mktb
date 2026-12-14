import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { isUuid } from "@/lib/domain/ids";
import { parseAutomation } from "@/lib/integrations/core/automation";
import { codeOf } from "@/lib/errors";

export async function GET(req: Request) {
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const project = new URL(req.url).searchParams.get("projectId");
  if (!isUuid(project)) return json({ error: "invalid-project" }, 400);
  const { data, error } = await session.sb.rpc("git_automation", { p_project: project });
  return error ? json({ error: "automation-unavailable" }, 503) : json({ automation: data });
}
export async function PUT(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const body = await req.json().catch(() => null) as { projectId?: unknown; automation?: unknown } | null;
  const automation = parseAutomation(body?.automation);
  if (!body || !isUuid(body.projectId) || !automation) return json({ error: "invalid-automation" }, 400);
  const { data, error } = await session.sb.rpc("configure_git_automation", { p_project: body.projectId, p_config: automation });
  if (error) {
    const code = codeOf(error);
    if (code === "42501") return json({ error: "forbidden" }, 403);
    return json({ error: "automation-save-failed" }, code?.startsWith("22") ? 400 : 503);
  }
  return json({ automation: data });
}
