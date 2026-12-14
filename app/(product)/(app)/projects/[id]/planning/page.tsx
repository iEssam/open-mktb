"use client";

import { CalendarX2, FolderX, Lock } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { PlanningBoard } from "@/components/planning/PlanningBoard";
import { LockedProject } from "@/components/security/LockedProject";
import { Button, Empty } from "@/components/ui";
import { useProjectInvitation } from "@/lib/invites/store";
import { isOpen } from "@/lib/invites/view";
import { DEMO_MODE } from "@/lib/mode";
import { useStore } from "@/lib/store";

export default function PlanningPage() {
  const t = useTranslations("routeStates");
  const { id } = useParams<{ id: string }>()!;
  const project = useStore((s) => s.projects.find((p) => p.id === id));
  const sprint = useStore((s) => s.sprints.find((sp) => sp.projectId === id && sp.status === "planning"));
  const userId = useStore((s) => s.currentUserId);
  const inv = useProjectInvitation(id, userId);
  if (!DEMO_MODE && inv && isOpen(inv)) {
    return (
      <div className="space-y-4 pt-10">
        <Empty icon={Lock} title={t("joinIncomplete")} text={t("joinIncompleteHelp")} />
        <div className="flex justify-center"><Link href={`/projects/${id}`}><Button variant="solid">{t("completeJoining")}</Button></Link></div>
      </div>
    );
  }
  if (!project) return <Empty icon={FolderX} title={t("projectMissing")} />;
  if (project.locked) return <LockedProject project={project} />;
  if (!sprint)
    return (
      <div className="pt-10">
        <Empty icon={CalendarX2} title={t("noPlanningSprint")} text={t("noPlanningSprintHelp")} />
        <div className="mt-4 text-center">
          <Link href={`/projects/${id}`} className="text-blue">{t("backToProject")}</Link>
        </div>
      </div>
    );
  return <PlanningBoard project={project} sprint={sprint} />;
}
