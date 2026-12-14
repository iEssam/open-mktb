"use client";

import { UserRoundX, Users } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Avatar, Segmented } from "@/components/ui";
import { Select } from "@/components/ui/Select";
import { assigneeChoices, filterByAssignee, type AssigneeFilter } from "@/lib/domain/assigneeFilter";
import { Kanban } from "../Kanban";
import { useMe, useStore } from "@/lib/store";
import { roleIn } from "@/lib/roles";
import { Project, Sprint } from "@/lib/types";
import { useUI } from "@/lib/ui";

export function Tasks({ project, sprint }: { project: Project; sprint?: Sprint }) {
  const t = useTranslations("projectTasks");
  const me = useMe()!;
  const tasks = useStore((s) => s.tasks);
  const members = useStore((s) => s.members);
  const [assignee, setAssignee] = useState<AssigneeFilter>(roleIn(project, me.id) === "developer" ? me.id : "all");
  const onlyMine = assignee === me.id;
  const setOnlyMine = (mine: boolean) => setAssignee(mine ? me.id : "all");
  const projectMembers = members.filter((m) => project.memberIds.includes(m.id));
  const [scope, setScope] = useState<"all" | "sprint" | "backlog">(sprint ? "sprint" : "all");
  const selectedScope = scope === "sprint" && !sprint ? "all" : scope;
  const projectTasks = tasks.filter((t) => t.projectId === project.id);
  const scopedTasks = projectTasks.filter((t) => selectedScope === "all" || (selectedScope === "backlog" ? t.sprintId === null : t.sprintId === sprint?.id));
  const list = filterByAssignee(scopedTasks, assignee);
  const say = useUI((s) => s.say);
  const scopes = [
    { value: "sprint", label: t("currentSprint"), count: projectTasks.filter((task) => task.sprintId === sprint?.id).length },
    { value: "backlog", label: t("backlog"), count: projectTasks.filter((task) => task.sprintId === null).length },
    { value: "all", label: t("allTasks"), count: projectTasks.length },
  ] as const;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Segmented label={t("scope")} value={selectedScope} onChange={setScope} options={scopes.map((s) => ({ ...s, disabled: s.value === "sprint" && !sprint }))} />
        <div className="w-56 max-w-full">
          <Select
            aria-label={t("assigneeFilter")}
            value={assignee}
            onChange={(v) => setAssignee(v as AssigneeFilter)}
            options={assigneeChoices(projectMembers, me.id).map((c) => {
              if (c.kind === "mine") return { value: c.value, label: t("myTasks"), leading: <Avatar member={me} size={20} /> };
              if (c.kind === "none") return { value: c.value, label: t("unassigned"), leading: <ChoiceIcon><UserRoundX size={13} strokeWidth={1.9} /></ChoiceIcon> };
              if (c.kind === "all") return { value: c.value, label: t("allMembers"), leading: <ChoiceIcon><Users size={13} strokeWidth={1.9} /></ChoiceIcon> };
              const m = projectMembers.find((x) => x.id === c.value)!;
              return { value: c.value, label: m.name, leading: <Avatar member={m} size={20} />, separated: c.separated, group: t("members") };
            })}
          />
        </div>
      </div>
      {assignee !== "all" && list.length === 0 && (
        <p role="status" className="mb-3 text-13 text-muted">
          {assignee === "none" ? t("noUnassigned") : onlyMine ? t("noneMine") : t("noneMember")}{" "}
          <button type="button" className="text-blue underline-offset-4 hover:underline" onClick={() => setAssignee("all")}>{t("showAll")}</button>
        </p>
      )}
      <Kanban key={`${project.id}:${selectedScope}`} tasks={list} projectId={project.id} sprintId={selectedScope === "sprint" ? sprint?.id ?? null : null} onTaskCreated={() => {
        setOnlyMine(false);
        say(selectedScope === "sprint" ? t("addedSprint") : t("addedBacklog"), onlyMine ? { label: t("myTasks"), run: () => setOnlyMine(true) } : undefined);
      }} />
    </div>
  );
}

function ChoiceIcon({ children }: { children: React.ReactNode }) {
  return <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-muted">{children}</span>;
}
