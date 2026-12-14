"use client";
import { PushSettings } from "./PushSettings";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";

import { AnimatePresence, motion } from "motion/react";
import { BellRing, X } from "lucide-react";
import { useFullyLoaded } from "@/lib/data/loadState";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Avatar, Button, cx, inputCls } from "@/components/ui";
import { LoadingRows } from "@/components/ui/LoadingFeedback";
import { AwayRow, useWhileAway } from "@/components/home/shared";
import { ago, firstName } from "@/lib/format";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { useTextLimit } from "@/components/ui/useTextLimit";
import type { Member, Task } from "@/lib/types";
import { NUDGE_PRESETS, NUDGE_REPLIES, readNudgeContent, renderNudgeContent, type NudgePreset } from "@/lib/domain/nudgeContent";
import { COLOR, EASE, SPRING } from "@/lib/design/tokens";

export function NudgeToast() {
  const t = useTranslations("nudges");
  const preset = useTranslations("nudgePresets");
  const reply = useTranslations("nudgeReplies");
  const me = useMe()!;
  const nudges = useStore((s) => s.nudges);
  const members = useStore((s) => s.members);
  const tasks = useStore((s) => s.tasks);
  const replyNudge = useStore((s) => s.replyNudge);
  const openTask = useUI((s) => s.openTask);
  const say = useUI((s) => s.say);
  const [dismissed, setDismissed] = useState<string[]>([]);

  const n = nudges
    .filter((x) => x.toId === me.id && !x.read && !dismissed.includes(x.id))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const from = n && members.find((m) => m.id === n.fromId);
  const task = n && tasks.find((t) => t.id === n.taskId);

  return (
    <div className="fixed start-3 end-3 bottom-20 z-float sm:start-auto sm:end-6 sm:w-[352px] lg:bottom-6">
      <AnimatePresence>
        {n && from && task && (
          <motion.div
            key={n.id}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ ...SPRING.nudge, delay: 0.6 }}
            className="rounded-24 p-4 shadow-floating sm:p-5"
            style={{ background: "var(--yellow-fill)", color: COLOR.onLight }}
          >
            <div className="flex items-start gap-3">
              <span className="relative">
                <Avatar member={from} size={42} />
                <motion.span
                  className="absolute -bottom-1 -start-1 flex h-5 w-5 items-center justify-center rounded-full bg-on-light text-yellow-fill"
                  animate={{ rotate: [0, -16, 14, -8, 0] }}
                  transition={{ delay: 1.1, duration: 0.7 }}
                >
                  <BellRing size={11} strokeWidth={2.2} />
                </motion.span>
              </span>
              <div className="min-w-0 flex-1">
                <div className="display text-19">{t("from", { name: firstName(from.name) })}</div>
                <button className="block truncate text-13 opacity-65 hover:underline" onClick={() => openTask(task.id)}>
                  {task.title}
                </button>
              </div>
              <button onClick={() => setDismissed((d) => [...d, n.id])} className="rounded-full p-1 opacity-50 hover:opacity-100" aria-label={t("close")}>
                <X size={17} />
              </button>
            </div>
            <div className="mt-3 rounded-14 bg-black/[0.07] px-4 py-2.5 text-15 font-medium">«{renderNudgeContent(readNudgeContent(n.message, n.messageFormat, NUDGE_PRESETS), preset)}»</div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {NUDGE_REPLIES.map((r) => (
                <button
                  key={r}
                  onClick={() => {
                    replyNudge(n.id, r, "preset");
                    say(t("replySent", { name: firstName(from.name) }));
                  }}
                  className="rounded-10 bg-on-light px-3 py-1.5 text-13 font-medium text-on-dark transition hover:bg-black active:scale-[0.97]"
                >
                  {reply(r)}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function NudgeCenter({ onClose }: { onClose: () => void }) {
  const t = useTranslations("nudges");
  const preset = useTranslations("nudgePresets");
  const reply = useTranslations("nudgeReplies");
  const locale = useLocale();
  const me = useMe()!;
  const nudges = useStore((s) => s.nudges);
  const members = useStore((s) => s.members);
  const tasks = useStore((s) => s.tasks);
  const markNudgesRead = useStore((s) => s.markNudgesRead);
  const openTask = useUI((s) => s.openTask);
  const away = useWhileAway();
  const full = useFullyLoaded();

  useEffect(() => () => markNudgesRead(), [markNudgesRead]);

  const items = nudges
    .filter((n) => n.toId === me.id || (n.fromId === me.id && n.reply))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 12);

  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: 0.16, ease: EASE.outQuint }}
      className="absolute end-0 top-11 flex max-h-[75dvh] w-[340px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-18 border-[0.5px] border-line-strong bg-surface-overlay shadow-floating max-sm:fixed max-sm:inset-x-3 max-sm:top-14 max-sm:w-auto"
    >
      <CurvedScrollArea label={t("notifications")} viewportClassName="p-1.5">
        <PushSettings title={t("notifications")} />
        {items.length === 0 && away.items.length === 0 && (full
          ? <div className="px-3 py-6 text-center text-14 text-muted">{t("empty")}</div>
          : <LoadingRows label={t("loading")} count={2} />)}
        {items.map((n) => {
          const incoming = n.toId === me.id;
          const other = members.find((m) => m.id === (incoming ? n.fromId : n.toId));
          const task = tasks.find((t) => t.id === n.taskId);
          if (!other || !task) return null;
          return (
            <button
              key={n.id}
              onClick={() => {
                openTask(task.id);
                onClose();
              }}
              className={cx("flex w-full items-start gap-3 rounded-12 px-3 py-2.5 text-start transition hover:bg-surface-overlay-hover", incoming && !n.read && "bg-surface-overlay-hover/70")}
            >
              <Avatar member={other} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block text-14 leading-6">
                  {t.rich(incoming ? "incoming" : "replyFrom", { name: firstName(other.name), title: task.title, person: (chunks) => <b className="font-medium"><bdi>{chunks}</bdi></b>, task: (chunks) => <b className="font-medium"><bdi>{chunks}</bdi></b> })}
                </span>
                <span className="block text-13 text-muted">«{incoming ? renderNudgeContent(readNudgeContent(n.message, n.messageFormat, NUDGE_PRESETS), preset) : n.reply && renderNudgeContent(readNudgeContent(n.reply, n.replyFormat, NUDGE_REPLIES), reply)}»</span>
                {incoming && n.reply && <span className="block text-12 text-faint">{t("yourReply", { reply: renderNudgeContent(readNudgeContent(n.reply, n.replyFormat, NUDGE_REPLIES), reply) })}</span>}
                <span className="block text-legacy-0.7188 text-faint">{ago(n.at, locale)}</span>
              </span>
              {incoming && !n.read && <span className="mt-2 h-2 w-2 rounded-full bg-red" />}
            </button>
          );
        })}
        {away.items.length > 0 && (
          <>
            <div className="px-3 pt-3 pb-1 text-12 font-medium text-faint">{t("whileAway", { since: ago(away.since, locale) })}</div>
            {away.items.map((it) => (
              <AwayRow key={it.id} item={it} onPick={onClose} floating />
            ))}
          </>
        )}
      </CurvedScrollArea>
    </motion.div>
  );
}

export function NudgeComposer({ task, target, onDone }: { task: Task; target: Member; onDone: () => void }) {
  const t = useTranslations("nudges");
  const preset = useTranslations("nudgePresets");
  const sendNudge = useStore((s) => s.sendNudge);
  const canNudge = useStore((s) => s.canNudge)(task.id, target.id);
  const say = useUI((s) => s.say);
  const limits = useTextLimit();
  const [selected, setSelected] = useState<NudgePreset | null>(NUDGE_PRESETS[0]);
  const [msg, setMsg] = useState(() => preset(NUDGE_PRESETS[0]));

  if (!canNudge) {
    return (
      <div className="rounded-14 bg-surface-2 p-4 text-14 text-muted">
        {t("recent", { name: firstName(target.name) })}
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="overflow-hidden">
      <div className="space-y-3 rounded-16 p-4" style={{ background: "color-mix(in oklab, var(--yellow) 12%, var(--surface))", boxShadow: "inset 0 0 0 0.5px color-mix(in oklab, var(--yellow) 40%, transparent)" }}>
        <div className="flex items-center gap-2 text-14 font-medium">
          <Avatar member={target} size={24} /> {t("to", { name: firstName(target.name) })}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {NUDGE_PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => { setSelected(p); setMsg(preset(p)); }}
              className={cx("rounded-legacy-9 px-2.5 py-1 text-13 transition", selected === p ? "bg-text text-bg" : "bg-surface text-muted hover:text-text")}
            >
              {preset(p)}
            </button>
          ))}
        </div>
        <input dir="auto" {...limits.bind("nudgeMessage")} className={inputCls} value={msg} onChange={(e) => { setSelected(null); setMsg(e.target.value); }} />
        <div className="flex gap-2">
          <Button
            variant="solid"
            onClick={() => {
              const choice = selected ?? (!msg.trim() ? NUDGE_PRESETS[0] : null);
              if (!choice && limits.reject("nudgeMessage", msg.trim())) return;
              if (sendNudge(task.id, target.id, choice ?? msg.trim(), choice ? "preset" : undefined)) say(t("sent", { name: firstName(target.name) }));
              onDone();
            }}
          >
            <BellRing size={15} strokeWidth={1.9} /> {t("send")}
          </Button>
          <Button variant="ghost" onClick={onDone}>
            {t("cancel")}
          </Button>
        </div>
        <div className="text-12 text-muted">{t("cooldown")}</div>
      </div>
    </motion.div>
  );
}
