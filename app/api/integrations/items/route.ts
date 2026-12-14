import { json } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
export async function GET(req: Request) {
  const session = await workspaceSession(); if (!session?.selected) return json({ error: "unauthenticated" }, 401);
  const offset = Number(new URL(req.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return json({ error: "invalid-offset" }, 400);
  const { data, error } = await session.sb.from("integration_task_links")
    .select("task_id,subtask_id,integration_items(*)").eq("workspace_id", session.selected.id)
    .order("task_id").order("item_id").range(offset, offset + 499);
  if (error) return json({ error: "integration-status-unavailable" }, 503);
  const links = (data ?? []).map(({ task_id, subtask_id, integration_items }) => ({
    task_id,
    integration_items: integration_items && { ...integration_items, subtask_id },
  }));
  return json({ links, nextOffset: data?.length === 500 ? offset + 500 : null });
}
