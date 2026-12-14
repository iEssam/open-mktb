"use client";

import { isComposingKey } from "@/lib/keyboard";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { AnimatePresence, motion } from "motion/react";
import { BellRing, Check, GitPullRequest, Pencil, Link2, Plus, Send, Trash2, X } from "lucide-react";
import { useFullyLoaded } from "@/lib/data/loadState";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, Button, cx, IconButton, inputCls, Pill, StatusDot } from "@/components/ui";
import { NudgeComposer } from "./Nudges";
import { BranchChip, CodeBlock } from "./CodeBlock";
import { subtaskBranchName } from "@/lib/integrations/gitlab";
import { subtaskStatus } from "@/lib/domain/tasks";
import { useIntegrationStatus } from "@/components/integrations/IntegrationStatus";
import { Conversation } from "./Conversation";
import { CopyTextButton, TaskMarkdown } from "./TaskMarkdown";
import { DatePicker } from "@/components/ui/Pickers";
import { Select } from "@/components/ui/Select";
import { isSupervisorOf } from "@/lib/roles";
import { useRequestTaskDelete } from "./menus";
import { BRAND, STATUS_ORDER } from "@/lib/labels";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Member, SubtaskStatus } from "@/lib/types";
import { DEMO_MODE } from "@/lib/mode";
import { QuickActionsBar } from "./QuickActions";
import { useShallow } from "zustand/react/shallow";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";
import { AutoTextarea } from "@/components/ui/AutoTextarea";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { COLOR, SPRING } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

/** Keeps the page behind from scrolling without hiding its scrollbar, which shifted the page and left a bare strip. */
const holdPage = (el: HTMLElement | null) => {
  if (!el) return;
  const stop = (event: Event) => event.preventDefault();
  el.addEventListener("wheel", stop, { passive: false });
  el.addEventListener("touchmove", stop, { passive: false });
};

export function TaskSheet() {
  const locale = useLocale();
  const id = useUI((s) => s.openTaskId);
  const t = useTranslations("taskSheet");
  const openTask = useUI((s) => s.openTask);
  const sheet = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = !!id;

  useLayoutEffect(() => {
    if (open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else {
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [open]);

  useLayoutEffect(() => {
    if (id) sheet.current?.focus({ preventScroll: true });
  }, [id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const panel = sheet.current;
      const ui = useUI.getState();
      if (!panel || ui.commandOpen || ui.confirm || e.defaultPrevented || isComposingKey(e)) return;
      if (e.key === "Escape") openTask(null);
      if (e.key !== "Tab") return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
        "a[href],button,input,select,textarea,[tabindex],[contenteditable=true]",
      )).filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length && !el.closest("[inert]"));
      const first = focusable[0], last = focusable.at(-1);
      const active = document.activeElement;
      if (!panel.contains(active) || active === panel || active === (e.shiftKey ? first : last)) {
        e.preventDefault();
        ((e.shiftKey ? last : first) ?? panel).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openTask]);

  return (
    <AnimatePresence>
      {id && (
        <>
          <Overlay
            key="scrim"
            data-task-sheet-backdrop
            ref={holdPage}
            layer="sheet"
            tone={40}
            blur="2px"
            className="touch-none overflow-hidden overscroll-contain"
            onClick={() => openTask(null)}
          />
          <motion.aside
            key="sheet"
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-label={t("taskDetails")}
            tabIndex={-1}
            className="fixed inset-y-0 end-0 z-sheet flex w-full max-w-[560px] flex-col overflow-hidden overscroll-contain bg-surface-overlay shadow-dialog sm:inset-y-2 sm:end-2 sm:rounded-28 sm:border sm:border-line"
            initial={{ x: locale === "ar" ? "-100%" : "100%" }}
            animate={{ x: 0 }}
            exit={{ x: locale === "ar" ? "-105%" : "105%" }}
            transition={SPRING.legacyTaskSheet}
          >
            <TaskBody key={id} id={id} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function TaskBody({ id }: { id: string }) {
  const limits = useTextLimit();
  const common = useTranslations("common");
  const { sprintLabel } = useSprintFormatter();
  const t = useTranslations("taskSheet");
  const statusLabel = useTranslations("labels.taskStatus");
  const requestTaskDelete = useRequestTaskDelete();
  const me = useMe()!;
  const s = useStore(useShallow((st) => ({ members: st.members, updateTask: st.updateTask, setStatus: st.setStatus, assign: st.assign, setSubtaskStatus: st.setSubtaskStatus, renameSubtask: st.renameSubtask, removeSubtask: st.removeSubtask, deleteTask: st.deleteTask, tasks: st.tasks, take: st.take, sprints: st.sprints, setPoints: st.setPoints, projects: st.projects, comments: st.comments, addSubtask: st.addSubtask, addLink: st.addLink, addComment: st.addComment, activity: st.activity })));
  const openTask = useUI((u) => u.openTask);
  const say = useUI((u) => u.say);
  const task = s.tasks.find((t) => t.id === id);
  const [nudgeTarget, setNudgeTarget] = useState<Member | null>(null);
  const [newSub, setNewSub] = useState("");
  const [editTitle, setEditTitle] = useState(false);
  const full = useFullyLoaded();
  const { items: codeItems } = useIntegrationStatus(id, "detail");

  if (!task) return null;
  const project = s.projects.find((p) => p.id === task.projectId)!;
  const sprint = s.sprints.find((sp) => sp.id === task.sprintId);
  const assignee = s.members.find((m) => m.id === task.assigneeId);
  const team = s.members.filter((m) => project.memberIds.includes(m.id));
  const comments = s.comments.filter((c) => c.taskId === id);
  const activity = s.activity.filter((a) => a.taskId === id);
  const subDone = task.subtasks.filter((x) => x.done).length;

  return (
    <>
      <div className="relative px-6 pt-5 pb-5" style={{ background: BRAND[project.color].bg, color: BRAND[project.color].fg }}>
        <div className="flex items-center justify-between">
          <Link href={`/projects/${project.id}`} onClick={() => openTask(null)} className="eyebrow hover:underline">
            {projectName(project, common("lockedProject"))} · {task.key}
            {task.jira && <span dir="ltr"> · {task.jira.key}</span>} {sprint ? `· ${sprintLabel(sprint)}` : `· ${t("backlog")}`}
          </Link>
          <div className="flex items-center gap-0.5">
            {isSupervisorOf(project, me.id) && (
              <button onClick={() => requestTaskDelete(task, s.deleteTask)} className="rounded-full p-1.5 opacity-80 hover:bg-black/10 hover:opacity-100" aria-label={t("deleteTask")} title={t("deleteTask")}>
                <Trash2 size={18} strokeWidth={1.8} />
              </button>
            )}
            <button onClick={() => openTask(null)} className="rounded-full p-1.5 opacity-80 hover:bg-black/10 hover:opacity-100" aria-label={t("close")}>
              <X size={20} />
            </button>
          </div>
        </div>
        {editTitle ? (
          <input
            autoFocus
            dir="auto"
            defaultValue={task.title}
            {...limits.bind("taskTitle")}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (e.target.value !== task.title && limits.reject("taskTitle", title, task.title)) return;
              if (title && e.target.value !== task.title && title !== task.title) s.updateTask(id, { title });
              setEditTitle(false);
            }}
            onKeyDown={(e) => { if (!isComposingKey(e.nativeEvent) && e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            className="display mt-2 w-full rounded-10 bg-black/10 px-2 py-1 text-start text-26 outline-none"
          />
        ) : (
          <h2 dir="auto" onClick={() => setEditTitle(true)} className="display mt-2 line-clamp-3 cursor-text text-start text-27 wrap-anywhere">
            {task.title}
          </h2>
        )}
      </div>

      <CurvedScrollArea label={t("taskDetails")} className="flex-1" viewportClassName="overscroll-contain px-6 py-6" contentClassName="space-y-6" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
        <QuickActionsBar task={task} project={project} team={team} assignee={assignee}>
          {(!DEMO_MODE || (task.mrs?.length ?? 0) > 0) && (
            <div>
              <Label>{t("code")}</Label>
              <CodeBlock task={task} hideBranch />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <DatePicker pill clearable aria-label={t("dueDate")} placeholder={t("duePlaceholder")} value={task.dueDate ?? ""} onChange={(v) => s.updateTask(id, { dueDate: v || null })} />
            {sprint ? <Pill color={sprint.status === "active" ? "blue" : "ivory"}>{sprintLabel(sprint)}</Pill> : null}
            {task.assigneeId && task.assigneeId !== me.id && assignee && (
              <Button variant="soft" className="!h-8 !rounded-full !px-3 !text-13" onClick={() => setNudgeTarget(nudgeTarget ? null : assignee)}>
                <BellRing size={14} strokeWidth={1.9} /> {t("nudge", { name: assignee.name.split(" ")[0] })}
              </Button>
            )}
          </div>
          {nudgeTarget && <NudgeComposer task={task} target={nudgeTarget} onDone={() => setNudgeTarget(null)} />}
        </QuickActionsBar>

        <div>
          <Label>{t("status")}</Label>
          <div className="grid grid-cols-5 gap-0.5 rounded-12 bg-surface-overlay-hover p-0.5">
            {STATUS_ORDER.map((st) => {
              const active = task.status === st;
              return (
                <button
                  key={st}
                  onClick={() => {
                    if (active) return;
                    const prev = task.status;
                    s.setStatus(id, st);
                    if (st === "done") say(t("completed"), { label: t("undo"), run: () => s.setStatus(id, prev) });
                  }}
                  className={cx("relative flex flex-col items-center gap-1 rounded-10 px-1 py-2 text-12 font-medium transition-colors sm:flex-row sm:justify-center sm:gap-1.5 sm:text-legacy-0.7812", active ? "text-text" : "text-muted hover:text-text")}
                >
                  {active && <motion.span layoutId="status-seg" className="absolute inset-0 rounded-10 bg-surface shadow-card hairline" transition={SPRING.indicator} />}
                  <span className="relative">
                    <StatusDot status={st} size={9} />
                  </span>
                  <span className="relative">{statusLabel(st)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <DescriptionBlock key={task.id} text={task.description} onSave={(description) => s.updateTask(id, { description })} />

        <div>
          <div className="flex items-center justify-between">
            <Label>{t("subtasks")}</Label>
            {task.subtasks.length > 0 && (
              <span className="num text-12 text-muted">
                {subDone}/{task.subtasks.length}
              </span>
            )}
          </div>
          <div className="space-y-1">
            {task.subtasks.map((st, i) => {
              const status = subtaskStatus(st);
              const requests = codeItems.filter(item => item.kind === "merge_request" && item.subtask_id === st.id);
              return (
                <div key={st.id} className="group flex flex-wrap items-center gap-x-2 gap-y-1 rounded-10 px-2 py-1 hover:bg-surface focus-within:bg-surface">
                  <button
                    type="button"
                    onClick={() => s.setSubtaskStatus(id, st.id, st.done ? "open" : "done")}
                    aria-pressed={st.done}
                    aria-label={t("toggleNamedSubtask", { title: st.title })}
                    className="flex h-8 w-6 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[Highlight]"
                  >
                    <span
                      className="flex h-5 w-5 items-center justify-center rounded-md border transition"
                      style={{
                        background: st.done ? "var(--green)" : "transparent",
                        borderColor: st.done ? "var(--green)" : status === "review" ? "var(--yellow)" : "var(--line-strong)",
                      }}
                    >
                      {st.done ? <Check size={13} color={COLOR.white} strokeWidth={3} aria-hidden="true" />
                        : status === "review" ? <span className="h-2 w-2 rounded-full" style={{ background: "var(--yellow)" }} /> : null}
                    </span>
                  </button>
                  <SubtaskTitle title={st.title} done={st.done} onRename={(title) => s.renameSubtask(id, st.id, title)} />
                  <div className="flex flex-wrap items-center gap-1">
                    {requests.map(request => (
                      <a key={request.id} href={request.url} target="_blank" rel="noreferrer" dir="ltr"
                        aria-label={t("openSubtaskRequest", { number: request.external_id })}
                        className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-xs text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[Highlight]">
                        <GitPullRequest size={13} aria-hidden="true" />{request.external_id}
                      </a>
                    ))}
                    <span className="opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100"><BranchChip name={subtaskBranchName(task, st, i)} /></span>
                    <Select
                        aria-label={t("namedSubtaskStatus", { title: st.title })}
                        value={status}
                        onChange={(value) => s.setSubtaskStatus(id, st.id, value as SubtaskStatus)}
                        iconOnly
                        options={(["open", "review", "done"] as const).map((value) => ({
                          value,
                          label: value === "open" ? t("subtaskOpen") : statusLabel(value),
                          leading: <StatusDot status={value === "open" ? "todo" : value} size={9} />,
                        }))}
                      />
                    <IconButton type="button" onClick={() => s.removeSubtask(id, st.id)} aria-label={t("deleteNamedSubtask", { title: st.title })} title={t("deleteSubtask")} className="shrink-0 text-muted">
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                </div>
              );
            })}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newSub.trim()) return;
                s.addSubtask(id, newSub.trim());
                setNewSub("");
              }}
              className="flex items-center gap-3 px-2 py-1"
            >
              <Plus size={18} className="text-faint" />
              <input dir="auto" {...limits.bind("subtaskTitle")} value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder={t("addStep")} className="flex-1 bg-transparent text-14 outline-none placeholder:text-faint" />
            </form>
          </div>
        </div>

        <LinksBlock id={id} links={task.links} />

        <Conversation comments={comments} activity={activity} full={full} meId={me.id} members={s.members} />
      </CurvedScrollArea>

      <Composer taskId={id} team={team} />
    </>
  );
}

function SubtaskTitle({ title, done, onRename }: { title: string; done: boolean; onRename: (title: string) => void }) {
  const limits = useTextLimit();
  const t = useTranslations("taskSheet");
  const common = useTranslations("common");
  const inputId = useId();
  const restoreFocus = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    restoreFocus.current = true;
    setDraft(null);
  };

  if (draft === null) return (
    <button
      type="button"
      aria-label={t("editNamedSubtask", { title })}
      onClick={() => setDraft(title)}
      ref={(button) => {
        if (button && restoreFocus.current) {
          restoreFocus.current = false;
          button.focus();
        }
      }}
      className="flex min-h-9 min-w-32 flex-1 items-center gap-2 rounded-md text-start text-14 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[Highlight]"
    >
        <span dir="auto" className={cx("min-w-0 line-clamp-2 text-start wrap-anywhere", done && "text-muted line-through")}>{title}</span>
      <Pencil size={12} aria-hidden="true" className="shrink-0 text-muted opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-60" />
    </button>
  );

  const name = draft === title ? title : draft.trim();
  return (
    <form
      className="flex min-w-48 flex-1 items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name || limits.reject("subtaskTitle", name, title)) return;
        if (name !== title) onRename(name);
        finish();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isComposingKey(event.nativeEvent)) return;
        event.preventDefault();
        finish();
      }}
    >
      <label htmlFor={inputId} className="sr-only">{t("subtaskName")}</label>
      <input
        {...limits.bind("subtaskTitle")}
        dir="auto"
        id={inputId}
        autoFocus
        required
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        className={cx(inputCls, "min-w-0 flex-1")}
      />
      <IconButton type="submit" disabled={!name} aria-label={t("saveSubtaskName")} className="shrink-0 disabled:opacity-40">
        <Check size={16} aria-hidden="true" />
      </IconButton>
      <IconButton type="button" onClick={finish} aria-label={common("cancel")} className="shrink-0">
        <X size={16} aria-hidden="true" />
      </IconButton>
    </form>
  );
}

function DescriptionBlock({ text, onSave }: { text: string; onSave: (text: string) => void }) {
  const t = useTranslations("taskSheet");
  const limits = useTextLimit();
  const [editing, setEditing] = useState(false);
  if (editing || !text.trim())
    return (
      <div>
        <Label>{t("description")}</Label>
        <AutoTextarea
          {...limits.bind("taskDescription")}
          autoFocus={editing}
          dir="auto"
          defaultValue={text}
          minRows={3}
          aria-label={t("description")}
          placeholder={t("descriptionPlaceholder")}
          onBlur={(e) => {
            if (limits.reject("taskDescription", e.target.value, text)) return;
            if (e.target.value !== text) onSave(e.target.value);
            setEditing(false);
          }}
          style={{ maxHeight: "min(24rem, 50dvh)", overflowY: "auto" }}
          className={cx(inputCls, "resize-none text-start leading-7")}
        />
      </div>
    );
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label>{t("description")}</Label>
        <div className="-mt-2 flex items-center text-muted">
          <CopyTextButton text={text} />
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-12 hover:bg-surface-2 hover:text-text">
            <Pencil size={12} /> {t("edit")}
          </button>
        </div>
      </div>
      <div className="max-w-[68ch] min-w-0 text-legacy-0.9687 leading-7 text-text"><TaskMarkdown text={text} /></div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-12 font-medium text-muted">{children}</div>;
}

function LinksBlock({ id, links }: { id: string; links: { id: string; label: string; url: string }[] }) {
  const t = useTranslations("taskSheet");
  const addLink = useStore((s) => s.addLink);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  return (
    <div>
      <div className="flex items-center justify-between">
        <Label>{t("attachments")}</Label>
        <button onClick={() => setAdding((a) => !a)} className="text-12 font-medium text-blue">
          + {t("link")}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {links.map((l, i) => (
          <a key={l.id ?? i} href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-10 bg-surface px-3 py-2 text-13 font-medium hover:bg-surface-2">
            <Link2 size={14} className="text-blue" /> {l.label}
          </a>
        ))}
        {links.length === 0 && !adding && <span className="text-13 text-faint">{t("noLinks")}</span>}
      </div>
      {adding && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!url.trim()) return;
            let label = url;
            try {
              label = new URL(url).hostname.replace("www.", "");
            } catch {}
            addLink(id, label, url);
            setUrl("");
            setAdding(false);
          }}
        >
          <input autoFocus dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("linkUrlPlaceholder")} className={inputCls} />
          <Button type="submit" variant="solid">
            {t("add")}
          </Button>
        </form>
      )}
    </div>
  );
}

function Composer({ taskId, team }: { taskId: string; team: Member[] }) {
  const t = useTranslations("taskSheet");
  const me = useMe()!;
  const addComment = useStore((s) => s.addComment);
  const limits = useTextLimit();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(false);
  const mention = /@([^\s@]*)$/.exec(text);
  const suggestions = mention ? team.filter((m) => m.id !== me.id && m.name.includes(mention[1])).slice(0, 5) : [];

  const submit = () => {
    if (!text.trim() || limits.reject("comment", text.trim())) return;
    addComment(taskId, text.trim());
    setText("");
    setPreview(false);
  };

  return (
    <div className="relative border-t border-line bg-bg px-4 py-3">
      <AnimatePresence>
        {suggestions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute inset-x-4 bottom-full mb-2 rounded-14 border border-line bg-surface-overlay p-1.5 shadow-floating"
          >
            {suggestions.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  const next = text.replace(/@([^\s@]*)$/, `@${m.name} `);
                  if (!limits.reject("comment", next)) setText(next);
                }}
                className="flex w-full items-center gap-2 rounded-10 px-2 py-1.5 text-14 hover:bg-surface-overlay-hover"
              >
                <Avatar member={m} size={24} /> {m.name}
                <span className="text-12 text-muted">{m.title}</span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      {text.trim() && <button type="button" onClick={() => setPreview(!preview)} className="mb-2 text-12 font-medium text-muted hover:text-text" aria-pressed={preview}>{preview ? t("editComment") : t("previewComment")}</button>}
      {preview && <div className="mb-2 max-h-40 overflow-y-auto rounded-14 bg-surface px-3 py-2 text-14 leading-7"><TaskMarkdown text={text} mentions={team.map((m) => m.name)} /></div>}
      <div className="flex items-end gap-2">
        <Avatar member={me} size={40} />
        <textarea
          {...limits.bind("comment")}
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (isComposingKey(e.nativeEvent)) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder={t("commentPlaceholder")}
          aria-label={t("commentPlaceholder")}
          className={cx(inputCls, "max-h-32 min-h-10 resize-none !rounded-20 !py-[9px] leading-6")}
        />
        <IconButton onClick={submit} disabled={!text.trim()} className="!size-10 shrink-0 !bg-text !text-bg !rounded-full disabled:opacity-30" aria-label={t("send")}>
          <Send size={17} className="rtl:-scale-x-100" />
        </IconButton>
      </div>
    </div>
  );
}
