import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hourIn, TZ_COOKIE } from "@/lib/greeting";
import { Shell } from "@/components/shell/Shell";
import { WorkspaceProvider } from "@/components/shell/WorkspaceProvider";
import { DEMO_MODE } from "@/lib/mode";
import { workspaceSession } from "@/lib/supabase/workspace";
import { canAdministerWorkspace, loadWorkspaceMembers } from "@/lib/workspaces";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (DEMO_MODE) return <Shell>{children}</Shell>;

  const s = await workspaceSession();
  if (!s) redirect("/login");
  if (!s.profile.onboarded) redirect("/onboarding");
  if (!s.selected) redirect("/workspaces");
  const hour = hourIn((await cookies()).get(TZ_COOKIE)?.value);
  const members = await loadWorkspaceMembers(s.sb, s.selected.id);
  return (
    <WorkspaceProvider
      key={`${s.user.id}:${s.selected.id}`}
      userId={s.user.id}
      members={members}
      isAdmin={canAdministerWorkspace(s.selected.role)}
      workspace={s.selected}
      workspaces={s.workspaces}
      platformAdmin={s.profile.is_super_admin === true}
      hour={hour}
    >
      <Shell>{children}</Shell>
    </WorkspaceProvider>
  );
}
