"use client";

import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { ArrowLeft, Check, GripVertical, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Logo } from "./Brand";
import { EASE, SPRING } from "@/lib/design/tokens";


const GLYPHS = "0123456789abcdefABCDEF#%&+=/";
const noise = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

function Cipher404() {
  const reduce = useReducedMotion();
  const [text, setText] = useState("404");
  useEffect(() => {
    if (reduce) return;
    let raf = 0, timer: ReturnType<typeof setTimeout>;
    const run = () => {
      const start = performance.now();
      const frame = (now: number) => {
        const t = (now - start) / 1400;
        if (t >= 1) { setText("404"); timer = setTimeout(run, 2600); return; }
        setText([..."404"].map((c, i) => (t < 0.45 || t < 0.45 + (i + 1) * 0.18 ? noise() : c)).join(""));
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    };
    timer = setTimeout(run, 900);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [reduce]);
  return (
    <div aria-label="404" className="relative select-none" dir="ltr">
      <span aria-hidden className="display block whitespace-nowrap text-[clamp(6rem,22vw,11rem)] leading-[0.9] tracking-tight text-text">
        {[...text].map((c, i) => (
          <span key={i} className={c === "404"[i] ? undefined : "text-blue"} style={{ display: "inline-block", width: "0.7em", textAlign: "center" }}>{c}</span>
        ))}
      </span>
    </div>
  );
}

const COLUMNS = [
  { id: "todo", color: "var(--faint)" },
  { id: "blocked", color: "var(--red)" },
  { id: "done", color: "var(--green)" },
] as const;

function LostTaskBoard() {
  const t = useTranslations("notFound");
  const router = useRouter();
  const reduce = useReducedMotion();
  const doneRef = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const [over, setOver] = useState(false);
  const [solved, setSolved] = useState(false);

  const overDone = (px: number, py: number) => {
    const r = doneRef.current?.getBoundingClientRect();
    return !!r && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
  };
  const finish = () => {
    setSolved(true);
    setTimeout(() => router.push("/home"), reduce ? 200 : 900);
  };

  return (
    <div className="relative w-full max-w-[34rem]">
      <div className="grid grid-cols-3 gap-2.5">
        {COLUMNS.map((c) => (
          <div
            key={c.id}
            ref={c.id === "done" ? doneRef : undefined}
            className="flex min-h-[11.5rem] flex-col rounded-20 p-2 transition-colors"
            style={{ background: c.id === "done" && (over || solved) ? "color-mix(in oklab, var(--green) 16%, var(--surface-2))" : "color-mix(in oklab, var(--surface-2) 70%, transparent)" }}
          >
            <div className="flex items-center gap-1.5 px-1.5 pt-0.5 pb-2 text-12 font-medium whitespace-nowrap">
              <span className="size-2 rounded-full" style={{ background: c.color }} /> {t(c.id)}
              <span className="num text-faint">{c.id === "blocked" && !solved ? 1 : c.id === "done" && solved ? 1 : 0}</span>
            </div>
            {c.id === "done" && !solved && (
              <div className={`m-0.5 grid flex-1 place-items-center rounded-14 border border-dashed px-2 text-center text-11 leading-5 transition-colors ${over ? "border-green text-green" : "border-line-strong text-faint"}`}>
                {t("dropHere")}
              </div>
            )}
            {c.id === "done" && solved && (
              <motion.div initial={reduce ? false : { scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="m-0.5 grid flex-1 place-items-center rounded-14 bg-green/15 text-green">
                <Check size={28} strokeWidth={2.4} />
              </motion.div>
            )}
          </div>
        ))}
      </div>

      {!solved && (
        <motion.div
          drag
          dragMomentum={false}
          dragElastic={0.12}
          style={{ x, y }}
          onDrag={(_, i) => setOver(overDone(i.point.x - window.scrollX, i.point.y - window.scrollY))}
          onDragEnd={(_, i) => {
            if (overDone(i.point.x - window.scrollX, i.point.y - window.scrollY)) return finish();
            setOver(false);
            void animate(x, 0, SPRING.dragReturn);
            void animate(y, 0, SPRING.dragReturn);
          }}
          whileDrag={{ rotate: -3, scale: 1.04, cursor: "grabbing" }}
          animate={reduce ? undefined : { rotate: [0, -1.2, 1.2, 0] }}
          transition={reduce ? undefined : { rotate: { duration: 2.4, repeat: Infinity, repeatDelay: 1.6 } }}
          className="absolute top-9 left-1/2 z-raised w-[calc((100%-1.25rem)/3-0.5rem)] -translate-x-1/2 cursor-grab touch-none"
          aria-label={t("cardLabel")}
        >
          <div className="relative mt-[18px] rounded-16 border-[0.5px] border-red/50 bg-surface px-2.5 pt-3 pb-2.5 text-start shadow-card ring-2 ring-red/15">
            <span dir="ltr" className="num absolute end-3 bottom-full flex h-[18px] items-center rounded-t-8 bg-blue px-2 text-10 font-semibold tracking-wide text-white">MKTB-404</span>
            <div className="flex items-start gap-1">
              <span className="min-w-0 flex-1 text-13 leading-5 font-medium">{t("cardTitle")}</span>
              <GripVertical size={14} className="mt-0.5 shrink-0 text-faint" />
            </div>
            <div className="mt-2 rounded-legacy-9 bg-red/10 px-2 py-1 text-10 leading-4 text-red">{t("blocker")}</div>
            <div className="mt-2 flex items-center justify-between text-10 text-faint">
              <span className="flex items-center gap-1"><Lock size={10} /> {t("encrypted")}</span>
              <span className="grid size-5 place-items-center rounded-full border border-dashed border-line-strong" title={t("unassigned")} />
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}

export default function NotFound() {
  const t = useTranslations("notFound");
  const reduce = useReducedMotion();
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-bg px-4 py-10">

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE.outQuint }}
        className="relative flex w-full max-w-5xl flex-col items-center gap-10 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex max-w-md flex-col items-center text-center lg:items-start lg:text-start">
          <Link href="/" aria-label={t("brand")} className="mb-8"><Logo size={26} /></Link>
          <Cipher404 />
          <h1 className="display mt-4 text-30 leading-tight sm:text-36">{t("title")}</h1>
          <p className="mt-3 text-legacy-0.9688 leading-7 text-muted">{t("body")}</p>
          <p className="mt-2 text-13 text-faint">{t("hint")}</p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <Link href="/home" className="inline-flex h-11 items-center gap-2 rounded-12 bg-text px-5 text-15 font-medium text-bg transition hover:brightness-110 active:scale-[0.98]">
              {t("home")} <ArrowLeft size={17} className="ltr:-scale-x-100" />
            </Link>
            <Link href="/projects" className="inline-flex h-11 items-center rounded-12 bg-surface-2 px-5 text-15 font-medium transition hover:bg-surface-3">{t("projects")}</Link>
          </div>
        </div>
        <LostTaskBoard />
      </motion.div>
    </main>
  );
}
