"use client";

import { CloudOff, FolderX, RefreshCw } from "lucide-react";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { JoinProject } from "@/components/invites/JoinProject";
import { UnlockReveal } from "@/components/invites/UnlockReveal";
import { ProjectSpace } from "@/components/project/ProjectSpace";
import { Button, Empty } from "@/components/ui";
import type { Invitation } from "@/lib/crypto/inviteFlow";
import { useInvites, useProjectInvitation } from "@/lib/invites/store";
import { isOpen, projectView, revealPending } from "@/lib/invites/view";
import { DEMO_MODE } from "@/lib/mode";
import { useStore } from "@/lib/store";
import Loading from "../../loading";

export default function ProjectPage() {
  const t = useTranslations("routeStates");
  const { id } = useParams<{ id: string }>()!;
  const userId = useStore((s) => s.currentUserId);
  const project = useStore((s) => s.projects.find((p) => p.id === id));
  const invitesLoaded = useInvites((s) => s.loaded);
  const invitesError = useInvites((s) => s.error);
  const refreshInvites = useInvites((s) => s.refresh);
  const live = useProjectInvitation(id, userId);
  const unlocked = !!project && !project.locked && !!userId && project.memberIds.includes(userId);

  const [joining, setJoining] = useState<Invitation | null>(null);
  const [revealing, setRevealing] = useState(false);
  useEffect(() => { setJoining(null); setRevealing(false); }, [id]);
  useEffect(() => { if (live && isOpen(live)) setJoining(live); }, [live]);
  const inv = live ?? (joining ? { ...joining, status: "cancelled" as const } : undefined);
  const scope = inv && userId ? { workspaceId: inv.workspace_id, userId, inviteId: inv.id } : null;

  const view = DEMO_MODE ? (project ? "project" : "missing") : projectView({
    inv, joining: !!joining, projectInStore: !!project, unlocked,
    invitesLoaded, invitesError: !!invitesError,
    revealPending: revealing || (!!scope && revealPending(scope)),
  });
  useEffect(() => {
    if (view === "reveal") setRevealing(true);
    if (view === "reveal" || view === "project") setJoining(null);
  }, [view]);

  if (view === "join" && inv && userId) return <JoinProject inv={inv} userId={userId} projectUnlocked={unlocked} />;
  if (view === "loading") return <Loading />;
  if (view === "fetch-error") {
    return (
      <div className="space-y-4 pt-4">
        <Empty icon={CloudOff} title={t("projectCheckError")} text={t("projectCheckHelp")} />
        <div className="flex justify-center"><Button variant="soft" onClick={() => void refreshInvites()}><RefreshCw size={15} /> {t("retry")}</Button></div>
      </div>
    );
  }
  if (!project) return <Empty icon={FolderX} title={t("projectMissing")} />;
  const space = <Suspense><ProjectSpace project={project} /></Suspense>;
  if (view === "reveal" && scope) return <UnlockReveal scope={scope} name={project.name}>{space}</UnlockReveal>;
  return space;
}
