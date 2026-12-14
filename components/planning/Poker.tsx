"use client";

import { DEMO_MODE } from "@/lib/mode";
import { SharedPoker } from "./SharedPoker";
import { FlipCard } from "./FlipCard";
import { AnimatePresence, motion } from "motion/react";
import { RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, Button, PlateNumber, cx } from "@/components/ui";
import { firstName } from "@/lib/format";
import { useMe, useStore } from "@/lib/store";
import { roleIn } from "@/lib/roles";
import { POINTS, type Points } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";
import { holdPageRef } from "@/lib/holdPageBehind";
import { SPRING } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

export function PokerModal() {
  const t = useTranslations("poker");
  const poker = useStore((s) => s.poker);
  const closePoker = useStore((s) => s.closePoker);
  return (
    <AnimatePresence>
      {poker && (
        <Overlay ref={holdPageRef} className="flex items-end justify-center p-0 sm:items-center sm:p-6" onClick={() => closePoker(null)}>
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={SPRING.sheet}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full max-w-[720px] flex-col overflow-hidden rounded-t-32 bg-surface-overlay shadow-dialog sm:rounded-32"
          >
            <CurvedScrollArea label={t("estimateWeight")} viewportClassName="p-6 sm:p-8">
              {DEMO_MODE ? <PokerBody key={poker.taskId} taskId={poker.taskId} /> : <SharedPoker key={poker.taskId} taskId={poker.taskId} />}
            </CurvedScrollArea>
          </motion.div>
        </Overlay>
      )}
    </AnimatePresence>
  );
}

function PokerBody({ taskId }: { taskId: string }) {
  const common = useTranslations("common");
  const t = useTranslations("poker");
  const me = useMe()!;
  const { tasks, projects, members, poker, vote, revealPoker, closePoker, simulateVote, restartPoker } = useStore(useShallow((s) => ({ tasks: s.tasks, projects: s.projects, members: s.members, poker: s.poker, vote: s.vote, revealPoker: s.revealPoker, closePoker: s.closePoker, simulateVote: s.simulateVote, restartPoker: s.restartPoker })));
  const task = tasks.find((t) => t.id === taskId)!;
  const project = projects.find((p) => p.id === task.projectId)!;
  const voters = useMemo(
    () => members.filter((m) => roleIn(project, m.id) === "developer"),
    [members, project],
  );
  const canVote = voters.some((v) => v.id === me.id);
  const votes = poker?.votes ?? {};
  const revealed = poker?.revealed ?? false;
  const myVote = votes[me.id];
  const allIn = voters.every((v) => votes[v.id]);
  const [direct, setDirect] = useState(false);

  useEffect(() => {
    if (revealed) return;
    const base = POINTS.indexOf((task.points ?? ([3, 5][task.title.length % 2] as Points)) as Points);
    const timers = voters
      .filter((v) => v.id !== me.id && !votes[v.id])
      .map((v, i) => {
        const h = [...(v.id + task.id)].reduce((a, c) => a + c.charCodeAt(0), 0);
        const shift = h % 5 === 0 ? 2 : (h % 3) - 1;
        const p = POINTS[Math.min(POINTS.length - 1, Math.max(0, base + shift))];
        return setTimeout(() => {
          simulateVote(v.id, p);
        }, 900 + i * 700 + (h % 5) * 250);
      });
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, poker?.taskId, Object.keys(votes).length === 0]);

  const values = voters.map((v) => votes[v.id]).filter(Boolean) as Points[];
  const spread = values.length ? POINTS.indexOf(Math.max(...values) as Points) - POINTS.indexOf(Math.min(...values) as Points) : 0;
  const counts = values.reduce<Record<number, number>>((a, v) => ((a[v] = (a[v] ?? 0) + 1), a), {});
  const suggested = (Object.entries(counts).sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))[0]?.[0] ?? null) as string | null;
  const [chosen, setChosen] = useState<Points | null>(null);
  const finalPick = chosen ?? (suggested ? (Number(suggested) as Points) : null);
  const lo = voters.find((v) => votes[v.id] === Math.min(...values));
  const hi = voters.find((v) => votes[v.id] === Math.max(...values));

  const restart = () => {
    restartPoker();
    setChosen(null);
  };

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="eyebrow text-muted">
            {t("title")} · {projectName(project, common("lockedProject"))} · {task.key}
          </div>
          <h2 className="mt-1 text-26 display">{task.title}</h2>
          {task.description && <p className="mt-2 text-14 text-muted">{task.description}</p>}
        </div>
        <button onClick={() => closePoker(null)} className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-text" aria-label={t("close")}>
          <X size={20} />
        </button>
      </div>

      <div className="mt-6 rounded-28 p-5" style={{ background: "var(--green)" }}>
        <div className="flex flex-wrap justify-center gap-4">
          {voters.map((v) => (
            <div key={v.id} className="flex flex-col items-center gap-2">
              <FlipCard value={votes[v.id]} revealed={revealed} mine={v.id === me.id} />
              <div className="flex items-center gap-1.5 text-12 font-medium text-white">
                <Avatar member={v} size={20} /> {v.id === me.id ? t("you") : firstName(v.name)}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 text-center text-13 font-medium text-white/85">
          {revealed ? t("revealed") : allIn ? t("allVoted") : t("voted", { count: values.length, total: voters.length })}
        </div>
      </div>

      {!revealed ? (
        <>
          <div className="mt-6 text-13 font-medium text-muted">{canVote ? t("chooseCard") : t("managerOnly")}</div>
          {canVote && <div className="mt-3 flex flex-wrap items-end gap-2">
            {POINTS.map((p) => (
              <motion.button
                key={p}
                whileHover={{ y: -6, rotate: -6 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => vote(p)}
                aria-label={t("weight", { n: p })}
                aria-pressed={myVote === p}
                className={cx("rounded-full transition", myVote && myVote !== p && "opacity-50 hover:opacity-100")}
              >
                <PlateNumber value={p} size={64} active={myVote === p} />
              </motion.button>
            ))}
          </div>}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button variant="solid" disabled={values.length === 0} onClick={revealPoker}>
              {t("reveal")}
            </Button>
            <Button variant="ghost" onClick={() => setDirect((d) => !d)}>
              {t("skipVoting")}
            </Button>
          </div>
          {direct && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {POINTS.map((p) => (
                <button key={p} onClick={() => closePoker(p)} aria-label={t("weight", { n: p })} className="rounded-full transition hover:-translate-y-0.5">
                  <PlateNumber value={p} size={40} />
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="mt-6 space-y-4">
          {spread >= 2 && lo && hi ? (
            <div className="rounded-14 p-4 text-14 leading-7" style={{ background: "color-mix(in oklab, var(--yellow) 18%, var(--surface))" }}>
              {t.rich("difference", { high: hi.id === me.id ? t("you") : firstName(hi.name), highValue: votes[hi.id], low: lo.id === me.id ? t("you") : firstName(lo.name), lowValue: votes[lo.id], strong: (chunks) => <b className="font-medium">{chunks}</b> })}
            </div>
          ) : (
            <div className="rounded-14 p-4 text-14" style={{ background: "color-mix(in oklab, var(--green) 16%, var(--surface))" }}>
              {t.rich("agreement", { strong: (chunks) => <b className="font-medium">{chunks}</b> })}
            </div>
          )}
          <div className="text-13 font-medium text-muted">{t("approveWeight")}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {POINTS.map((p) => (
              <button
                key={p}
                onClick={() => setChosen(p)}
                aria-label={t("weight", { n: p })}
                aria-pressed={finalPick === p}
                className={cx("relative rounded-full transition hover:-translate-y-0.5", finalPick !== p && !counts[p] && "opacity-40 hover:opacity-100")}
              >
                <PlateNumber value={p} size={52} active={finalPick === p} />
                {!!counts[p] && (
                  <span className="num absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-text px-1 text-11 font-bold text-bg">×{counts[p]}</span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="solid" disabled={!finalPick} onClick={() => closePoker(finalPick)}>
              {t("approveValue", { n: finalPick ?? 0 })}
            </Button>
            <Button variant="soft" onClick={restart}>
              <RotateCcw size={15} /> {t("anotherRound")}
            </Button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
