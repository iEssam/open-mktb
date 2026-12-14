import { redirect } from "next/navigation";
import { workspaceSession } from "@/lib/supabase/workspace";
import { WorkspaceManager } from "@/components/shell/WorkspaceManager";
export default async function WorkspacesPage() {
  const s = await workspaceSession();
  if (!s) redirect("/login");
  if (!s.profile.onboarded) redirect("/onboarding");
  return <WorkspaceManager workspaces={s.workspaces} selected={s.selected?.id ?? null} userId={s.user.id} />;
}
