"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowLeftRight, Ellipsis, Flower2, Pause, Pencil, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Button, cx } from "@/components/ui";
import { ProjectForm } from "./ProjectForm";
import { useUI } from "@/lib/ui";
import { useStore } from "@/lib/store";
import { Project } from "@/lib/types";
import { holdPageRef } from "@/lib/holdPageBehind";
import { EASE } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";
import { MENU_ITEM } from "@/components/ui/MenuItem";
import { SURFACE } from "@/components/ui/surface";

export function ProjectMenu({ project, paused, onJira }: { project: Project; paused: boolean; onJira: () => void }) {
  const t = useTranslations("projectActions");
  const common = useTranslations("common");
  const name = projectName(project, common("lockedProject"));
  const router = useRouter();
  const setProjectStatus = useStore((s) => s.setProjectStatus);
  const say = useUI((u) => u.say);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [burying, setBurying] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.min(Math.max(8, r.left), window.innerWidth - 208 - 8), top: r.bottom + 6 });
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const item = MENU_ITEM.link;
  return (
    <div ref={ref} className="relative">
      <button onClick={toggle} className="flex h-9 w-9 items-center justify-center rounded-10 bg-black/15 transition hover:bg-black/25" aria-label={t("settings")} aria-expanded={open}>
        <Ellipsis size={18} />
      </button>
      {createPortal(
      <AnimatePresence>
        {open && pos && (
          <motion.div
            ref={menuRef}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE.outQuint }}
            style={{ position: "fixed", left: pos.left, top: pos.top }}
            className={cx(SURFACE.menu, "z-menu w-52 text-text")}
          >
            <button className={item} onClick={() => (setEditing(true), setOpen(false))}>
              <Pencil size={15} strokeWidth={1.8} /> {t("edit")}
            </button>
            <button className={item} onClick={() => (onJira(), setOpen(false))}>
              <ArrowLeftRight size={15} strokeWidth={1.8} /> Jira
            </button>
            <button
              className={item}
              onClick={() => {
                setProjectStatus(project.id, paused ? "active" : "paused");
                say(paused ? t("resumed") : t("paused"));
                setOpen(false);
              }}
            >
              {paused ? <Play size={15} strokeWidth={1.8} /> : <Pause size={15} strokeWidth={1.8} />} {paused ? t("resume") : t("pause")}
            </button>
            <div className="my-1 h-px bg-line" />
            <button className={cx(item, "hover:!text-red")} onClick={() => (setBurying(true), setOpen(false))}>
              <Flower2 size={15} strokeWidth={1.8} /> {t("bury")}
            </button>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body,
      )}
      {createPortal(
      <AnimatePresence>
        {editing && <ProjectForm project={project} onClose={() => setEditing(false)} />}
        {burying && (
          <Overlay ref={holdPageRef} tone={55} className="flex items-center justify-center p-4" onClick={() => setBurying(false)}>
            <motion.div
              initial={{ scale: 0.96, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.97, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-pill rounded-b-24 bg-surface-2 px-7 pt-16 pb-7 text-center text-text"
            >
              <Flower2 size={26} strokeWidth={1.4} className="mx-auto text-muted" />
              <div className="display mt-3 text-24">{t.rich("buryTitle", { name, project: (chunks) => <bdi>{chunks}</bdi> })}</div>
              <p className="mt-2 text-14 leading-7 text-muted">
                {t("buryDescription")}
              </p>
              <div className="mt-6 flex justify-center gap-2">
                <Button variant="ghost" onClick={() => setBurying(false)}>
                  {t("keep")}
                </Button>
                <Button
                  variant="solid"
                  onClick={() => {
                    setProjectStatus(project.id, "buried");
                    say(t("buried", { name }));
                    router.push("/projects");
                  }}
                >
                  {t("buryConfirm")}
                </Button>
              </div>
            </motion.div>
          </Overlay>
        )}
      </AnimatePresence>,
      document.body,
      )}
    </div>
  );
}
