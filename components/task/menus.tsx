"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { ArrowDownToLine, ArrowUpFromLine, BellRing, CalendarDays, Copy, ExternalLink, Hand, Link2, Pause, Play, Trash2, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { cx, StatusDot } from "@/components/ui";
import { menuHandler, type MenuItem } from "@/lib/contextMenu";
import { firstName } from "@/lib/format";
import { STATUS_ORDER } from "@/lib/labels";
import { isSupervisorOf, roleIn } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { useProjectStatuses } from "@/lib/useProjectStatus";
import type { Project, Task } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";

export function useRequestTaskDelete() {
  const t = useTranslations("task");
  return (task: Pick<Task, "id" | "key" | "title">, remove: (id: string) => boolean, after?: () => void) => {
    const { ask, say, openTask } = useUI.getState();
    ask({
      title: t("deleteTitle", { title: task.title }),
      body: t("deleteBody", { key: task.key }),
      confirmLabel: t("delete"),
      danger: true,
      onConfirm: () => {
        if (!remove(task.id)) return say(t("deleteDenied"));
        openTask(null);
        after?.();
        say(t("deleted"));
      },
    });
  };
}

const copy = (text: string) => navigator.clipboard?.writeText(text).catch(() => {});

export function useTaskMenu() {
  const { sprintLabel } = useSprintFormatter();
  const requestTaskDelete = useRequestTaskDelete();
  const t = useTranslations("task");
  const statuses = useTranslations("labels.taskStatus");
  const shortStatus = useTranslations("task.shortStatus");
  const me = useMe()!;
  const s = useStore(useShallow((st) => ({ sprints: st.sprints, setStatus: st.setStatus, moveToSprint: st.moveToSprint, canNudge: st.canNudge, take: st.take, setProjectStatus: st.setProjectStatus, sendNudge: st.sendNudge, projects: st.projects, members: st.members, assign: st.assign, deleteTask: st.deleteTask })));
  const openTask = useUI((u) => u.openTask);
  const say = useUI((u) => u.say);

  return (task: Task) =>
    menuHandler(() => {
      const project = s.projects.find((p) => p.id === task.projectId)!;
      const assignee = s.members.find((m) => m.id === task.assigneeId);
      const sprint = s.sprints.find((sp) => sp.id === task.sprintId);
      const planning = s.sprints.find((sp) => sp.projectId === project.id && sp.status === "planning");
      const canManage = isSupervisorOf(project, me.id);
      const items: MenuItem[] = [
        { kind: "label", label: `${task.key} · ${task.title}` },
        { label: t("open"), icon: ExternalLink, onClick: () => openTask(task.id) },
        {
          kind: "custom",
          render: (close) => (
            <div className="flex items-center justify-between gap-0.5 px-1.5 py-1">
              {STATUS_ORDER.map((st) => (
                <button
                  key={st}
                  title={statuses(st)}
                  onClick={() => {
                    close();
                    if (st === task.status) return;
                    const prev = task.status;
                    s.setStatus(task.id, st);
                    say(t("statusChanged", { status: statuses(st) }), { label: t("undo"), run: () => s.setStatus(task.id, prev) });
                  }}
                  className={cx("flex flex-1 flex-col items-center gap-1 rounded-8 py-1.5 text-legacy-0.65 transition hover:bg-surface-2", st === task.status ? "bg-surface-2 text-text" : "text-muted")}
                >
                  <StatusDot status={st} size={10} />
                  <span className="whitespace-nowrap">{shortStatus(st)}</span>
                </button>
              ))}
            </div>
          ),
        },
        { kind: "separator" },
      ];

      if (!task.assigneeId && roleIn(project, me.id) === "developer")
        items.push({ label: t("take"), icon: Hand, onClick: () => (s.take(task.id), say(t("taken"))) });
      if (assignee && assignee.id !== me.id)
        items.push({
          label: t("nudge", { name: firstName(assignee.name) }),
          icon: BellRing,
          disabled: !s.canNudge(task.id, assignee.id),
          hint: s.canNudge(task.id, assignee.id) ? undefined : t("recently"),
          onClick: () => s.sendNudge(task.id, assignee.id, "status", "preset") && say(t("nudgeSent", { name: firstName(assignee.name) })),
        });
      if (assignee && (assignee.id === me.id || canManage))
        items.push({ label: assignee.id === me.id ? t("release") : t("removeAssignee"), icon: UserMinus, onClick: () => s.assign(task.id, null) });

      if (sprint) items.push({ label: t("backlog"), icon: ArrowDownToLine, onClick: () => s.moveToSprint(task.id, null) });
      else if (planning) items.push({ label: t("addToSprint", { sprint: sprintLabel(planning) }), icon: ArrowUpFromLine, onClick: () => s.moveToSprint(task.id, planning.id) });

      items.push(
        { kind: "separator" },
        { label: t("copyKey"), icon: Copy, hint: task.key, onClick: () => (copy(task.key), say(t("keyCopied"))) },
      );
      if (canManage) items.push({ kind: "separator" }, { label: t("delete"), icon: Trash2, danger: true, onClick: () => requestTaskDelete(task, s.deleteTask) });
      return items;
    });
}

export function useProjectMenu() {
  const t = useTranslations("project");
  const common = useTranslations("common");
  const me = useMe()!;
  const router = useRouter();
  const setProjectStatus = useStore((s) => s.setProjectStatus);
  const statuses = useProjectStatuses();
  const say = useUI((u) => u.say);

  return (project: Project) =>
    menuHandler(() => {
      const state = statuses.get(project.id);
      const items: MenuItem[] = [
        { kind: "label", label: projectName(project, common("lockedProject")) },
        { label: t("open"), icon: ExternalLink, onClick: () => router.push(`/projects/${project.id}`) },
        { label: t("planSprint"), icon: CalendarDays, onClick: () => router.push(`/projects/${project.id}/planning`) },
        { label: t("copyLink"), icon: Link2, onClick: () => (copy(`${location.origin}/projects/${project.id}`), say(t("copiedLink"))) },
      ];
      if (isSupervisorOf(project, me.id) && state?.status !== "buried") {
        const paused = state?.status === "paused";
        items.push(
          { kind: "separator" },
          {
            label: paused ? t("resume") : t("pause"),
            icon: paused ? Play : Pause,
            onClick: () => (setProjectStatus(project.id, paused ? "active" : "paused"), say(paused ? t("resumed") : t("paused"))),
          },
        );
      }
      return items;
    });
}
