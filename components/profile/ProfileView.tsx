"use client";
import { useTextLimit } from "@/components/ui/useTextLimit";

import { AnimatePresence, motion } from "motion/react";
import { Check, Palette } from "lucide-react";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { dirOf } from "@/i18n/config";
import { usePresence, usePresenceActions } from "@/lib/usePresence";
import { Avatar, Button, Card, cx, inputCls, SectionTitle } from "@/components/ui";
import { TaskRow } from "@/components/task/TaskRow";
import { ProjectProgressCard } from "@/components/home/shared";
import { BRAND, BRAND_COLORS, WORK_STATUS } from "@/lib/labels";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Member, WorkStatus } from "@/lib/types";
import { AvatarPicker } from "@/components/ui/AvatarPicker";
import { myProjectsByRole, roleIn } from "@/lib/roles";
import { useShallow } from "zustand/react/shallow";
import { COLOR } from "@/lib/design/tokens";

export function ProfileView({ member }: { member: Member }) {
  const t = useTranslations("profile");
  const roleLabel = useTranslations("labels.role");
  const statusLabel = useTranslations("labels.workStatus");
  const me = useMe()!;
  const { projects, tasks, sprints } = useStore(useShallow((s) => ({ projects: s.projects, tasks: s.tasks, sprints: s.sprints })));
  const isMe = me.id === member.id;
  const pageAlign = dirOf(useLocale()) === "rtl" ? "text-right" : "text-left";
  const [customizing, setCustomizing] = useState(false);
  const cover = BRAND[member.cover];
  const presence = usePresence(member);
  const { setOverride } = usePresenceActions();
  const ws = WORK_STATUS[presence.status];
  const { all: memberProjects, developing } = myProjectsByRole(projects, member.id);
  const activeIds = new Set(sprints.filter((s) => s.status === "active").map((s) => s.id));
  const current = tasks.filter((t) => t.assigneeId === member.id && t.status !== "done" && t.sprintId && activeIds.has(t.sprintId));
  const doneCount = tasks.filter((t) => t.assigneeId === member.id && t.status === "done").length;

  return (
    <div className="pt-4">
      <motion.div
        layout
        className={cx("relative overflow-hidden rounded-28 px-6 pb-7 sm:px-10", isMe ? "pt-16" : "pt-8")}
        style={{ background: cover.bg, color: cover.fg }}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="pointer-events-none absolute -bottom-10 end-8 flex items-end gap-3 opacity-[0.12]" aria-hidden>
          {[120, 170, 100, 150].map((h, i) => (
            <span key={i} className="w-6 rounded-full bg-current" style={{ height: h }} />
          ))}
        </div>
        <div className="relative flex flex-wrap items-end gap-5">
          <motion.div whileHover={{ rotate: -4, scale: 1.03 }} className="rounded-full bg-black/15 p-1.5">
            <Avatar member={member} size={108} />
          </motion.div>
          <div className="min-w-0 flex-1">
            <div dir="auto" className={cx("eyebrow line-clamp-2 wrap-anywhere", pageAlign)}>{member.title}</div>
            <h1 dir="auto" className={cx("display line-clamp-2 text-36 wrap-anywhere sm:text-44", pageAlign)}>{member.name}</h1>
            <p dir="auto" className={cx("max-w-lg text-16 opacity-85", pageAlign)}>{member.bio}</p>
          </div>
        </div>
        {isMe && (
          <button
            onClick={() => setCustomizing((c) => !c)}
            className="absolute end-4 top-4 z-raised inline-flex h-9 items-center gap-2 rounded-legacy-11 bg-black/15 px-3.5 text-14 font-medium transition hover:bg-black/25 sm:end-6 sm:top-5"
          >
            <Palette size={16} strokeWidth={1.8} /> {customizing ? t("done") : t("customize")}
          </button>
        )}
        <div className="relative mt-6 flex flex-wrap gap-1.5">
          {isMe ? (
            (Object.keys(WORK_STATUS) as WorkStatus[]).map((k) => {
              const S = WORK_STATUS[k];
              return (
                <button
                  key={k}
                  onClick={() => setOverride(k, me.override?.until ?? null)}
                  className={cx("inline-flex items-center gap-1.5 rounded-10 px-3 py-1.5 text-13 font-medium transition", presence.status === k ? "bg-black/75 text-white" : "bg-black/10 hover:bg-black/20")}
                >
                  <S.icon size={14} strokeWidth={1.8} /> {statusLabel(k)}
                </button>
              );
            })
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-10 bg-black/15 px-3 py-1.5 text-13 font-medium">
              <ws.icon size={14} strokeWidth={1.8} /> {statusLabel(presence.status)}
            </span>
          )}
        </div>
      </motion.div>

      <AnimatePresence>{customizing && isMe && <Customizer member={member} onSaved={() => setCustomizing(false)} />}</AnimatePresence>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {developing.length > 0 && (
            <Card className="!p-2.5 sm:!p-3">
              <div className="px-3 pt-2">
                <SectionTitle eyebrow={t("currentSprints")} title={isMe ? t("myCurrentWork") : t("currentWork")} />
              </div>
              {current.length ? current.map((task) => <TaskRow key={task.id} task={task} />) : <div className="px-3 py-6 text-14 text-muted">{t("noOpenTasks")}</div>}
            </Card>
          )}
          <div>
            <SectionTitle title={t("projects")} />
            <div className="space-y-2.5">
              {memberProjects.map((p) => (
                <div key={p.id} className="relative">
                  <ProjectProgressCard project={p} />
                  <span className="pointer-events-none absolute -top-2 start-4 rounded-legacy-7 bg-surface-3 px-2 py-0.5 text-11 font-medium text-muted">
                    {roleLabel(roleIn(p, member.id)!)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-4">
          {doneCount > 0 && (
            <div className="rounded-22 p-6" style={{ background: "var(--green)", color: COLOR.white }}>
              <div className="eyebrow">{t("workJourney")}</div>
              <div className="num mt-1 text-56 leading-none font-light">{doneCount}</div>
              <div className="mt-2 text-14 opacity-85">{t("completedTasks", { n: doneCount })}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Customizer({ member, onSaved }: { member: Member; onSaved: () => void }) {
  const t = useTranslations("profile");
  const limits = useTextLimit();
  const updateMember = useStore((s) => s.updateMember);
  const say = useUI((u) => u.say);
  const [bio, setBio] = useState(member.bio);
  const [title, setTitle] = useState(member.title);
  const save = () => {
    const nextTitle = title === member.title ? title : title.trim();
    const nextBio = bio === member.bio ? bio : bio.trim();
    if (limits.reject("profileTitle", nextTitle, member.title) || limits.reject("profileBio", nextBio, member.bio)) return;
    updateMember(member.id, { bio: nextBio, title: nextTitle });
    say(t("saved"));
    onSaved();
  };
  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
      <Card className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          <Label>{t("avatar")}</Label>
          <AvatarPicker member={member} onChange={(avatar) => updateMember(member.id, { avatar })} />
        </div>
        <div className="space-y-5">
          <div>
            <Label>{t("avatarColor")}</Label>
            <ColorRow value={member.avatar.color} onChange={(c) => updateMember(member.id, { avatar: { ...member.avatar, color: c } })} />
          </div>
          <div>
            <Label>{t("coverColor")}</Label>
            <ColorRow value={member.cover} onChange={(c) => updateMember(member.id, { cover: c })} />
          </div>
        </div>
        <div>
          <Label>{t("jobTitle")}</Label>
          <input dir="auto" {...limits.bind("profileTitle")} value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
        </div>
        <div>
          <Label>{t("shortBio")}</Label>
          <input dir="auto" {...limits.bind("profileBio")} value={bio} onChange={(e) => setBio(e.target.value)} className={inputCls} />
        </div>
        <div className="md:col-span-2">
          <Button variant="solid" onClick={save}>
            {t("save")}
          </Button>
          <span className="ms-3 text-12 text-muted">{t("saveHint")}</span>
        </div>
      </Card>
    </motion.div>
  );
}

function ColorRow({ value, onChange }: { value: Member["cover"]; onChange: (c: Member["cover"]) => void }) {
  const colorLabel = useTranslations("labels.color");
  return (
    <div className="flex gap-2.5">
      {BRAND_COLORS.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          className="hairline flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-110"
          style={{ background: BRAND[c].bg, color: BRAND[c].fg }}
          aria-label={colorLabel(c)}
        >
          {value === c && <Check size={16} strokeWidth={2.5} />}
        </button>
      ))}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-12 font-medium text-muted">{children}</div>;
}
