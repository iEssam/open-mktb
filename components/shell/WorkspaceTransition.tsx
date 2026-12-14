"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { WorkspaceBadge } from "./WorkspaceBadge";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";
import { EASE } from "@/lib/design/tokens";


const ARRIVAL = "mktb-workspace-arrival";
const FRESH_MS = 20_000;

export function noteArrival(to: string) {
  try { sessionStorage.setItem(ARRIVAL, JSON.stringify({ to, at: Date.now() })); } catch {   }
}
let arrivalRead: { value: string | null } | null = null;
function takeArrival(): string | null {
  if (!arrivalRead) arrivalRead = { value: readArrival() };
  return arrivalRead.value;
}
function readArrival(): string | null {
  try {
    const raw = sessionStorage.getItem(ARRIVAL);
    sessionStorage.removeItem(ARRIVAL);
    const v = raw ? (JSON.parse(raw) as { to?: unknown; at?: unknown }) : null;
    return v && typeof v.to === "string" && typeof v.at === "number" && Date.now() - v.at < FRESH_MS ? v.to : null;
  } catch { return null; }
}

function Card({ id, name, step, reduce }: { id: string; name: string; step: string; reduce: boolean }) {
  return (
    <motion.div
      layoutId="workspace-curtain-card"
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
      transition={{ duration: reduce ? 0.15 : 0.35, ease: EASE.outQuint }}
      className="flex w-[min(20rem,calc(100vw-2rem))] flex-col items-center gap-4 rounded-24 border-[0.5px] border-line-strong bg-surface px-6 py-7 text-center shadow-card"
    >
      <WorkspaceBadge id={id} size={48} />
      <span className="relative block h-8 w-full overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={name}
            className="display absolute inset-0 truncate text-22 leading-8"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -28 }}
            transition={{ duration: reduce ? 0.12 : 0.42, ease: EASE.outQuint }}
          >
            {name}
          </motion.span>
        </AnimatePresence>
      </span>
      <span className="relative block h-[3px] w-28 overflow-hidden rounded-full bg-surface-3">
        <motion.span className="absolute inset-y-0 w-1/3 rounded-full bg-blue" initial={{ x: "-110%" }} animate={{ x: "330%" }}
          transition={reduce ? { duration: 0 } : { duration: 1.1, ease: "easeInOut", repeat: Infinity }} />
      </span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={step} className="text-13 text-muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          {step}
        </motion.span>
      </AnimatePresence>
    </motion.div>
  );
}

function Backdrop({ children, solid }: { children: React.ReactNode; solid?: boolean }) {
  const reduce = !!useReducedMotion();
  return (
    <motion.div
      role="status"
      aria-live="polite"
      className={solid ? "fixed inset-0 z-takeover grid place-items-center bg-bg" : "fixed inset-0 z-takeover grid place-items-center bg-bg/75 backdrop-blur-md"}
      initial={{ opacity: solid ? 1 : 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0.12 : 0.3, ease: EASE.outQuint }}
    >
      {children}
    </motion.div>
  );
}

export type Leaving = { from: { id: string; name: string }; to: { id: string; name: string }; phase: "saving" | "moving" } | null;

export function LeavingCurtain({ leaving }: { leaving: Leaving }) {
  const t = useTranslations("shell");
  const reduce = !!useReducedMotion();
  const [shown, setShown] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!leaving) { setShown(null); return; }
    setShown(leaving.from);
    const t = setTimeout(() => setShown(leaving.to), reduce ? 0 : 260);
    return () => clearTimeout(t);
  }, [leaving?.from.id, leaving?.to.id, reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {leaving && (
        <Backdrop key="leaving">
          <motion.div aria-hidden className="absolute inset-0 -z-raised bg-bg" initial={{ opacity: 0 }} animate={{ opacity: shown?.id === leaving.to.id ? 1 : 0 }} transition={{ duration: reduce ? 0.12 : 0.4, ease: EASE.outQuint }} />
          <Card id={(shown ?? leaving.from).id} name={(shown ?? leaving.from).name} step={leaving.phase === "saving" ? t("saving") : t("moving", { name: leaving.to.name })} reduce={reduce} />
        </Backdrop>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function ArrivalCurtain({ ready, workspaceId }: { ready: boolean; workspaceId: string }) {
  const t = useTranslations("shell");
  const reduce = !!useReducedMotion();
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => { setTo(takeArrival()); }, []);
  return (
    <AnimatePresence>
      {to && !ready && (
        <Backdrop key="arriving" solid>
          <Card id={workspaceId} name={to} step={t("preparing", { name: to })} reduce={reduce} />
        </Backdrop>
      )}
    </AnimatePresence>
  );
}
