import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { isUuid } from "@/lib/domain/ids";
import { cleanPlaceName } from "@/lib/places/validation";
import { resolvePlacesWorkspace } from "@/lib/places/scope";
import { placeFailure } from "@/lib/places/errors";

async function scoped(req: Request) {
  const session = await workspaceSession();
  if (!session) return { error: json({ error: "unauthenticated" }, 401) } as const;
  const requested = new URL(req.url).searchParams.get("workspace");
  const target = resolvePlacesWorkspace(requested, session.selected, session.workspaces);
  if ("error" in target) return { error: json({ error: target.error }, target.error === "invalid-workspace" ? 400 : 403) } as const;
  return { session, workspace: target.workspace } as const;
}
const fail = (cause: unknown) => {
  const { error, status } = placeFailure(cause);
  return json({ error }, status);
};

export async function GET(req: Request) {
  const scope = await scoped(req); if ("error" in scope) return scope.error;
  const { session: s, workspace } = scope;
  const { data, error } = await s.sb.from("workspace_places").select("id,name").eq("workspace_id", workspace.id).order("created_at").order("id");
  return error ? json({ error: "places-unavailable" }, 503) : json({ places: data ?? [], canManage: workspace.role !== "member" });
}
export async function POST(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const scope = await scoped(req); if ("error" in scope) return scope.error;
  const { session: s, workspace } = scope;
  const body = await req.json().catch(() => null) as { name?: unknown } | null;
  const name = cleanPlaceName(body?.name);
  if (!name) return json({ error: "invalid-name" }, 400);
  const { data, error } = await s.sb.rpc("add_workspace_place", { w: workspace.id, place_name: name });
  return error ? fail(error) : json({ place: { id: data.id, name: data.name } });
}
export async function PATCH(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const scope = await scoped(req); if ("error" in scope) return scope.error;
  const { session: s, workspace } = scope;
  const body = await req.json().catch(() => null) as { id?: unknown; name?: unknown } | null;
  const name = cleanPlaceName(body?.name);
  if (!isUuid(body?.id) || !name) return json({ error: "invalid-name" }, 400);
  const { data, error } = await s.sb.rpc("rename_workspace_place", { w: workspace.id, place: body!.id, place_name: name });
  return error ? fail(error) : json({ place: { id: data.id, name: data.name } });
}
export async function DELETE(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const scope = await scoped(req); if ("error" in scope) return scope.error;
  const { session: s, workspace } = scope;
  const body = await req.json().catch(() => null) as { id?: unknown } | null;
  if (!isUuid(body?.id)) return json({ error: "invalid-place" }, 400);
  const { error } = await s.sb.rpc("delete_workspace_place", { w: workspace.id, place: body!.id });
  return error ? fail(error) : json({ ok: true });
}
