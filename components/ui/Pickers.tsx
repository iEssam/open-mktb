"use client";
import { CurvedScrollArea } from "./CurvedScrollArea";

import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, parse, startOfMonth, startOfWeek } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx, inputCls } from "@/components/ui";
import { dateLocales } from "@/lib/dateLocale";
import { EASE } from "@/lib/design/tokens";
import { SURFACE } from "@/components/ui/surface";

export function Popover({ anchor, open, onClose, width, height, scrollable, label, children }: { anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; width: number; height: number; scrollable?: boolean; label?: string; children: ReactNode }) {
  const t = useTranslations("calendar");
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    if (!scrollable) {
      const top = below >= height ? r.bottom + 6 : above >= height ? r.top - 6 - height : Math.max(8, Math.min(r.bottom + 6, window.innerHeight - height - 8));
      setPos({ left, top, maxH: height });
      return;
    }
    const down = below >= height || below >= above;
    setPos({ left, ...(down ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }), maxH: Math.max(160, Math.min(height, down ? below : above)) });
  }, [open, anchor, width, height, scrollable]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !ref.current?.contains(t)) onClose();
    };
    const away = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away, true);
    };
  }, [open, anchor, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && pos && (
        <motion.div
          ref={ref}
          initial={{ opacity: 0, y: pos.top !== undefined ? -4 : 4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
          transition={{ duration: 0.16, ease: EASE.outQuint }}
          style={{ position: "fixed", left: pos.left, width, top: pos.top, bottom: pos.bottom, maxHeight: scrollable ? pos.maxH : undefined }}
          className={cx("z-popover", SURFACE.popover, scrollable ? "flex flex-col overflow-hidden" : "p-2")}
        >
          {scrollable ? <CurvedScrollArea label={label ?? t("timeOptions")} viewportClassName="p-2">{children}</CurvedScrollArea> : children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Trigger({ btn, open, onClick, icon: Icon, children, "aria-label": label }: { btn: RefObject<HTMLButtonElement | null>; open: boolean; onClick: () => void; icon: typeof Clock; children: ReactNode; "aria-label"?: string }) {
  return (
    <button ref={btn} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={onClick} className={cx(inputCls, "flex items-center gap-2 text-start", open && "!border-blue")}>
      <span className="num min-w-0 flex-1 truncate">{children}</span>
      <Icon size={16} strokeWidth={1.8} className="shrink-0 text-faint" />
    </button>
  );
}


export function DatePicker({ value, onChange, disabled, clearable, placeholder, pill, "aria-label": label }: { value: string; onChange: (v: string) => void; disabled?: (d: Date) => boolean; clearable?: boolean; placeholder?: string; pill?: boolean; "aria-label"?: string }) {
  const t = useTranslations("calendar");
  const dateLocale = dateLocales[useLocale()];
  const week = { locale: dateLocale };
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const parsed = value ? parse(value, "yyyy-MM-dd", new Date()) : null;
  const selected = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  const today = new Date();
  const [month, setMonth] = useState(startOfMonth(selected ?? today));

  const days = eachDayOfInterval({ start: startOfWeek(month, week), end: endOfWeek(endOfMonth(month), week) });
  const head = eachDayOfInterval({ start: startOfWeek(today, week), end: addDays(startOfWeek(today, week), 6) });

  const pick = (d: Date) => {
    onChange(format(d, "yyyy-MM-dd"));
    setOpen(false);
  };

  return (
    <>
      {pill ? (
        <button
          ref={btn}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={label}
          onClick={() => {
            setMonth(startOfMonth(selected ?? today));
            setOpen((o) => !o);
          }}
          className={cx("inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-13 font-medium transition hover:bg-surface-3", open && "ring-2 ring-blue/30", !selected && "text-muted")}
        >
          <CalendarDays size={14} strokeWidth={1.8} className="shrink-0 text-faint" />
          <span className="num">{selected ? format(selected, "d MMM yyyy", { locale: dateLocale }) : placeholder ?? t("chooseDate")}</span>
        </button>
      ) : (
        <Trigger
          btn={btn}
          open={open}
          icon={CalendarDays}
          aria-label={label}
          onClick={() => {
            setMonth(startOfMonth(selected ?? today));
            setOpen((o) => !o);
          }}
        >
          {selected ? format(selected, "d MMM yyyy", { locale: dateLocale }) : placeholder ?? t("chooseDate")}
        </Trigger>
      )}
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={280} height={316}>
        <div className="flex items-center justify-between px-1 pb-2">
          <button type="button" onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-full p-1.5 text-muted hover:bg-surface-overlay-hover hover:text-text" aria-label={t("previousMonth")}>
            <ChevronRight size={17} strokeWidth={1.8} className="ltr:rotate-180" />
          </button>
          <span className="display text-15">{format(month, "MMMM yyyy", { locale: dateLocale })}</span>
          <button type="button" onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-full p-1.5 text-muted hover:bg-surface-overlay-hover hover:text-text" aria-label={t("nextMonth")}>
            <ChevronLeft size={17} strokeWidth={1.8} className="ltr:rotate-180" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-11 font-medium text-faint">
          {head.map((d) => (
            <span key={d.getDay()} className="py-1">
              {format(d, "EEEEE", { locale: dateLocale })}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {days.map((d) => {
            const isSel = !!selected && isSameDay(d, selected);
            const isToday = isSameDay(d, today);
            const off = !!disabled?.(d);
            return (
              <button
                key={d.toISOString()}
                type="button"
                disabled={off}
                aria-label={format(d, "PPPP", { locale: dateLocale })}
                onClick={() => pick(d)}
                className={cx(
                  "num mx-auto flex h-8 w-8 items-center justify-center rounded-full text-13 transition",
                  off ? "cursor-not-allowed text-faint/40" : isSel ? "bg-text font-bold text-bg" : isSameMonth(d, month) ? "text-text hover:bg-surface-overlay-hover" : "text-faint/60 hover:bg-surface-overlay-hover",
                  isToday && !isSel && !off && "font-bold text-blue",
                )}
              >
                {format(d, "d")}
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex items-center justify-center gap-1 border-t-[0.5px] border-line pt-1.5">
          {clearable && selected && (
            <button type="button" onClick={() => { onChange(""); setOpen(false); }} className="rounded-legacy-9 px-3 py-1 text-13 font-medium text-muted hover:bg-surface-overlay-hover hover:text-red">
              {t("clear")}
            </button>
          )}
          <button type="button" disabled={!!disabled?.(today)} onClick={() => pick(today)} className="rounded-legacy-9 px-3 py-1 text-13 font-medium text-blue hover:bg-blue/10 disabled:cursor-not-allowed disabled:text-faint disabled:hover:bg-transparent">
            {t("today")}
          </button>
        </div>
      </Popover>
    </>
  );
}


const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
};
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
export function TimePicker({ value, onChange, after, min = "00:00", max = "23:45", "aria-label": label }: { value: string; onChange: (v: string) => void; after?: string; min?: string; max?: string; "aria-label"?: string }) {
  const t = useTranslations("calendar");
  const dateLocale = dateLocales[useLocale()];
  const label12 = (v: string) => format(parse(v, "HH:mm", new Date()), "h:mm a", { locale: dateLocale });
  const duration = (m: number) => {
    const hours = Math.floor(m / 60), minutes = m % 60;
    if (!hours) return t("durationMinutes", { n: minutes });
    if (!minutes) return t("durationHours", { n: hours });
    return t("durationCombined", { hours: t("durationHours", { n: hours }), minutes: t("durationMinutes", { n: minutes }) });
  };
  const btn = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const start = after ? toMin(after) : -1;
  const set = new Set<number>();
  for (let m = toMin(min); m <= toMin(max); m += 15) if (m > start) set.add(m);
  const options = [...set].sort((a, b) => a - b);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      const viewport = selected?.closest<HTMLElement>(".curved-scroll-viewport");
      if (!selected || !viewport) return;
      const item = selected.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      viewport.scrollTop += item.top - bounds.top - (viewport.clientHeight - item.height) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <>
      <Trigger btn={btn} open={open} icon={Clock} aria-label={label} onClick={() => setOpen((o) => !o)}>
        {label12(value)}
      </Trigger>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={190} height={264} scrollable>
        <div ref={listRef} role="listbox" className="space-y-0.5">
          {options.map((m) => {
            const v = fromMin(m);
            const sel = v === value;
            return (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={sel}
                onClick={() => {
                  onChange(v);
                  setOpen(false);
                }}
                className={cx("flex w-full items-center justify-between gap-2 rounded-10 px-3 py-1.5 text-14 transition", sel ? "bg-text font-medium text-bg" : "hover:bg-surface-overlay-hover")}
              >
                <span className="num whitespace-nowrap">{label12(v)}</span>
                {after && <span className={cx("num whitespace-nowrap text-11", sel ? "opacity-70" : "text-faint")}>{duration(m - start)}</span>}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}


const iso = (d: Date) => format(d, "yyyy-MM-dd");

export function DateRangePicker({ start, end, onChange, disabled, "aria-label": label }: { start: string; end: string; onChange: (start: string, end: string) => void; disabled?: (d: Date) => boolean; "aria-label"?: string }) {
  const t = useTranslations("calendar");
  const dateLocale = dateLocales[useLocale()];
  const week = { locale: dateLocale };
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const s = parse(start, "yyyy-MM-dd", new Date());
  const e = parse(end, "yyyy-MM-dd", new Date());
  const [month, setMonth] = useState(startOfMonth(s));
  const today = new Date();

  const days = eachDayOfInterval({ start: startOfWeek(month, week), end: endOfWeek(endOfMonth(month), week) });
  const head = eachDayOfInterval({ start: startOfWeek(today, week), end: addDays(startOfWeek(today, week), 6) });

  const a = from ?? start;
  const b = from ? (hover ?? from) : end;
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;

  const close = () => {
    setOpen(false);
    setFrom(null);
    setHover(null);
  };
  const pick = (d: Date) => {
    const k = iso(d);
    if (!from) {
      setFrom(k);
      return;
    }
    onChange(k < from ? k : from, k < from ? from : k);
    close();
  };

  const sameYear = s.getFullYear() === e.getFullYear();
  const text = `${format(s, sameYear ? "d MMM" : "d MMM yyyy", { locale: dateLocale })} – ${format(e, "d MMM yyyy", { locale: dateLocale })}`;

  return (
    <>
      <Trigger
        btn={btn}
        open={open}
        icon={CalendarRange}
        aria-label={label}
        onClick={() => {
          if (open) return close();
          setMonth(startOfMonth(s));
          setOpen(true);
        }}
      >
        {text}
      </Trigger>
      <Popover anchor={btn} open={open} onClose={close} width={288} height={356}>
        <div className="flex items-center justify-between px-1 pb-2">
          <button type="button" onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-full p-1.5 text-muted hover:bg-surface-overlay-hover hover:text-text" aria-label={t("previousMonth")}>
            <ChevronRight size={17} strokeWidth={1.8} className="ltr:rotate-180" />
          </button>
          <span className="display text-15">{format(month, "MMMM yyyy", { locale: dateLocale })}</span>
          <button type="button" onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-full p-1.5 text-muted hover:bg-surface-overlay-hover hover:text-text" aria-label={t("nextMonth")}>
            <ChevronLeft size={17} strokeWidth={1.8} className="ltr:rotate-180" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-11 font-medium text-faint">
          {head.map((d) => (
            <span key={d.getDay()} className="py-1">
              {format(d, "EEEEE", { locale: dateLocale })}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7" onMouseLeave={() => setHover(null)}>
          {days.map((d) => {
            const k = iso(d);
            const off = !!disabled?.(d);
            const isLo = k === lo;
            const isHi = k === hi;
            const inside = k > lo && k < hi;
            const edge = isLo || isHi;
            return (
              <div key={k} className="relative flex h-9 items-center justify-center">
                {(inside || (isLo && lo !== hi) || (isHi && lo !== hi)) && <span className={cx("absolute inset-y-1 bg-blue/15", inside ? "inset-x-0" : isLo ? "start-1/2 end-0" : "start-0 end-1/2")} />}
                <button
                  type="button"
                  disabled={off}
                  aria-label={format(d, "PPPP", { locale: dateLocale })}
                  onClick={() => pick(d)}
                  onMouseEnter={() => from && !off && setHover(k)}
                  className={cx(
                    "num relative flex h-8 w-8 items-center justify-center rounded-full text-13 transition",
                    off ? "cursor-not-allowed text-faint/40" : edge ? "bg-text font-bold text-bg" : isSameMonth(d, month) ? "text-text hover:bg-surface-overlay-hover" : "text-faint/60 hover:bg-surface-overlay-hover",
                    isSameDay(d, today) && !edge && !off && "font-bold text-blue",
                  )}
                >
                  {format(d, "d")}
                </button>
              </div>
            );
          })}
        </div>
        <div className="mt-1 border-t-[0.5px] border-line pt-2 text-center text-12 font-medium text-muted">{from ? t("chooseEnd") : t("chooseRange")}</div>
      </Popover>
    </>
  );
}
