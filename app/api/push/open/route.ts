import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { workspaceSession } from "@/lib/supabase/workspace";
import { WORKSPACE_COOKIE } from "@/lib/workspaces";
import { isUuid } from "@/lib/push/validation";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const taskId = url.searchParams.get("task");
  if (!isUuid(taskId)) return NextResponse.redirect(new URL("/home", url));
  const session = await workspaceSession();
  if (!session) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url));
  const { data: task } = await session.sb.from("tasks").select("id,project_id,workspace_id").eq("id", taskId).maybeSingle();
  if (!task || !session.workspaces.some(w => w.id === task.workspace_id)) return NextResponse.redirect(new URL("/home", url));
  (await cookies()).set(WORKSPACE_COOKIE, task.workspace_id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31536000 });
  const response = NextResponse.redirect(new URL(`/projects/${task.project_id}?task=${task.id}`, url));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
