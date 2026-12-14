"use client";

import { isComposingKey } from "@/lib/keyboard";

import { Pencil, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { cleanSprintName } from "@/lib/domain/sprints";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { useStore } from "@/lib/store";
import type { Sprint } from "@/lib/types";
import { DEMO_MODE } from "@/lib/mode";

export function SprintNameField({ sprint, editable, className }: { sprint: Sprint; editable: boolean; className?: string }) {
  const t = useTranslations("sprintNameField");
  const limits = useTextLimit();
  const setSprintName = useStore((s) => s.setSprintName);
  const [draft, setDraft] = useState(sprint.name ?? "");
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setDraft(sprint.name ?? ""); }, [sprint.name, editing]);
  if (!editable || (sprint.name === undefined && !DEMO_MODE) || sprint.status === "done") return null;
  const save = () => {
    if (limits.reject("sprintName", draft, sprint.name)) return;
    if (draft !== (sprint.name ?? "")) setSprintName(sprint.id, cleanSprintName(draft));
    setEditing(false);
  };
  if (!editing)
    return (
      <button type="button" onClick={() => setEditing(true)} className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-13 text-muted hover:bg-surface-2 hover:text-text", className)}>
        <Pencil size={13} /> {sprint.name ? t("change") : t("add")}
      </button>
    );
  return (
    <span className={cx("inline-flex max-w-full items-center gap-1.5", className)}>
      <input
        autoFocus
        dir="auto"
        value={draft}
        {...limits.bind("sprintName")}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (isComposingKey(e.nativeEvent)) return;
          if (e.key === "Enter") { e.preventDefault(); save(); }
          if (e.key === "Escape") { setDraft(sprint.name ?? ""); setEditing(false); }
        }}
        placeholder={t("placeholder")}
        aria-label={t("name")}
        className="w-64 min-w-0 max-w-full rounded-10 border border-line bg-surface px-3 py-1.5 text-14 outline-none focus:border-blue"
      />
      {draft && (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDraft(""); setEditing(false); setSprintName(sprint.id, null); }} className="rounded-full p-1 text-faint hover:bg-surface-2 hover:text-text" aria-label={t("clear")} title={t("clear")}>
          <X size={14} />
        </button>
      )}
    </span>
  );
}
