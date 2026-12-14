import { exceedsTextLimit } from "@/lib/inputLimits";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { WORKSPACE_COOKIE } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await workspaceSession();
  return session ? json({ workspaces: session.workspaces }) : json({ error: "unauthenticated" }, 401);
}

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const session = await workspaceSession();
  if (!session) return json({ error: "unauthenticated" }, 401);
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  if (typeof body?.name !== "string" || !body.name.trim() || exceedsTextLimit("workspaceName", body.name.trim())) return json({ error: "invalid-name" }, 400);
  const t = await getTranslations("calendar");
  const { data, error } = await session.sb.rpc("create_workspace", { workspace_name: body.name, default_places: t.raw("defaultPlaces") as string[] });
  return error ? json({ error: "workspace-create-failed" }, 400) : json({ id: data });
}

export async function PATCH(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const session = await workspaceSession();
  if (!session) return json({ error: "unauthenticated" }, 401);
  const body = (await req.json().catch(() => null)) as { workspaceId?: unknown } | null;
  const workspaceId = body?.workspaceId;
  if (typeof workspaceId !== "string" || !session.workspaces.some((w) => w.id === workspaceId)) return json({ error: "forbidden" }, 403);
  (await cookies()).set(WORKSPACE_COOKIE, workspaceId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return json({ ok: true });
}
