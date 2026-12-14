"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Lock, LockOpen } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { EncryptedText } from "@/components/ui/EncryptedText";
import { markRevealDone } from "@/lib/invites/view";
import { useTranslations } from "next-intl";

type Scope = Parameters<typeof markRevealDone>[0];

const OPEN_MS = 420;
const DONE_MS = 1250;

export function UnlockReveal({ scope, name, children }: { scope: Scope; name: string; children: ReactNode }) {
  const t = useTranslations("invite");
  const reduce = !!useReducedMotion();
  const [stage, setStage] = useState<"locked" | "open" | "done">(reduce ? "done" : "locked");

  const { workspaceId, userId, inviteId } = scope;
  useEffect(() => {
    markRevealDone({ workspaceId, userId, inviteId });
    if (reduce) { setStage("done"); return; }
    const a = setTimeout(() => setStage("open"), OPEN_MS);
    const b = setTimeout(() => setStage("done"), DONE_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [workspaceId, userId, inviteId, reduce]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      {stage === "done" ? (
        <motion.div key="project" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.12 }}>
          {children}
        </motion.div>
      ) : (
        <motion.div key="reveal" role="status" aria-label={t("openingProject")} exit={{ opacity: 0 }} transition={{ duration: 0.1 }}
          className="mx-auto mt-4 flex max-w-2xl flex-col items-center gap-4 rounded-32 bg-surface-2 px-6 py-14 text-center">
          <motion.span
            animate={stage === "open" ? { scale: [1, 1.12, 1], rotate: [0, -8, 0] } : { scale: 1 }}
            transition={{ duration: 0.45 }}
            className={stage === "open" ? "grid size-16 place-items-center rounded-20 bg-green/15 text-green transition-colors" : "grid size-16 place-items-center rounded-20 bg-blue/15 text-blue transition-colors"}
          >
            {stage === "open" ? <LockOpen size={28} strokeWidth={1.8} /> : <Lock size={28} strokeWidth={1.8} />}
          </motion.span>
          <EncryptedText mode="decrypt" active text={name} className="display text-32" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
