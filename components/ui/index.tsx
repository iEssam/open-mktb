"use client";

import { isComposingKey } from "@/lib/keyboard";

import { motion } from "motion/react";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { blobatarUri } from "blobatar/uri";
import { Avatar as DiceBearAvatar, Style } from "@dicebear/core";
import shapes from "@dicebear/styles/shapes.json";
import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BRAND, STATUS_COLOR, WORK_STATUS } from "@/lib/labels";
import { useTranslations } from "next-intl";
import { initials } from "@/lib/format";
import type { AvatarPattern, BrandColor, Member, Project, TaskStatus } from "@/lib/types";
import { usePresence } from "@/lib/usePresence";
import { COLOR, EASE, SPRING } from "@/lib/design/tokens";
import { SURFACE } from "./surface";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

/** The wordmark with the four bars. Defined in components/marketing/Brand.tsx so server pages can render it. */
export { Logo } from "@/components/marketing/Brand";

function BlobFace({ seed }: { seed: string }) {
  const src = useMemo(() => blobatarUri(seed), [seed]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="h-[84%] w-[84%]" draggable={false} />;
}

export function Avatar({
  member,
  size = 36,
  ring,
  status,
  className,
}: {
  member: Pick<Member, "name" | "avatar"> & Partial<Pick<Member, "id" | "workStatus" | "schedule" | "override">>;
  size?: number;
  ring?: boolean;
  status?: boolean;
  className?: string;
}) {
  const a = member.avatar;
  const b = BRAND[a.color];
  // A photo the viewer may not load (e.g. an admin outside the workspace, or a removed file) falls back to the creature.
  const [failed, setFailed] = useState<string | null>(null);
  const photo = a.kind === "photo" && a.photo && a.photo !== failed ? a.photo : null;
  return (
    <span className={cx("relative inline-flex shrink-0", className)} style={{ width: size, height: size }} title={member.name}>
      <span
        className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full"
        style={{ background: photo ? "var(--surface-3)" : b.bg, color: b.fg, boxShadow: ring ? "0 0 0 2px var(--bg)" : "inset 0 0 0 0.5px rgba(0,0,0,.08)" }}
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="h-full w-full object-cover" draggable={false} onError={() => setFailed(photo)} />
        ) : (
          <BlobFace seed={a.seed || member.name} />
        )}
      </span>
      {status && member.id && <PresenceDot member={member as Pick<Member, "id" | "schedule" | "override">} size={size} />}
      {status && !member.id && member.workStatus && <WorkDot status={member.workStatus} size={size} />}
    </span>
  );
}

function WorkDot({ status, size }: { status: keyof typeof WORK_STATUS; size: number }) {
  return (
    <span
      className="absolute -bottom-px -end-px rounded-full"
      style={{ width: Math.max(8, size * 0.26), height: Math.max(8, size * 0.26), background: WORK_STATUS[status].color, boxShadow: "0 0 0 2px var(--bg)" }}
    />
  );
}

function PresenceDot({ member, size }: { member: Pick<Member, "id" | "schedule" | "override">; size: number }) {
  return <WorkDot status={usePresence(member).status} size={size} />;
}

export function AvatarStack({ members, size = 28, max = 4 }: { members: Member[]; size?: number; max?: number }) {
  const shown = members.slice(0, max);
  return (
    <span className="inline-flex items-center">
      {shown.map((m, i) => (
        <Avatar key={m.id} member={m} size={size} ring className={i ? "-ms-1.5" : ""} />
      ))}
      {members.length > max && (
        <span
          className="num -ms-1.5 flex items-center justify-center rounded-full bg-surface-3 text-11 font-medium text-muted"
          style={{ width: size, height: size, boxShadow: "0 0 0 2px var(--bg)" }}
        >
          +{members.length - max}
        </span>
      )}
    </span>
  );
}

const projectShapeStyle = new Style(shapes);

export function ProjectMark({ project, size = 28 }: { project: Pick<Project, "id" | "mark">; size?: number }) {
  const mark = project.mark;
  const seed = mark.type === "shape" ? mark.seed : project.id;
  const image = mark.type === "image" ? mark.src : undefined;
  const src = useMemo(() => image ?? new DiceBearAvatar(projectShapeStyle, { seed }).toDataUri(), [image, seed]);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 object-cover" style={{ borderRadius: size * 0.3 }} draggable={false} />
  );
}

export function Pill({ children, color, solid, className, ...rest }: { color?: BrandColor; solid?: boolean } & ComponentProps<"span">) {
  const b = color ? BRAND[color] : null;
  return (
    <span
      {...rest}
      className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-legacy-0.7812 font-medium whitespace-nowrap", className)}
      style={{
        background: b ? (solid ? b.bg : b.soft) : "var(--surface-2)",
        color: b && solid ? b.fg : b ? (color === "ivory" || color === "ink" ? "var(--text)" : b.bg) : "var(--muted)",
        ...rest.style,
      }}
    >
      {children}
    </span>
  );
}

export function StatusDot({ status, size = 8 }: { status: TaskStatus; size?: number }) {
  if (status === "done")
    return (
      <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size + 2, height: size + 2, background: STATUS_COLOR.done }}>
        <svg width={size * 0.8} height={size * 0.8} viewBox="0 0 24 24" fill="none" stroke={COLOR.white} strokeWidth="4">
          <path d="M5 12l5 5L20 7" />
        </svg>
      </span>
    );
  if (status === "todo")
    return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, boxShadow: `inset 0 0 0 1.5px ${STATUS_COLOR.todo}` }} />;
  if (status === "doing")
    return (
      <span
        className="inline-block shrink-0 rounded-full"
        style={{ width: size, height: size, background: `conic-gradient(${STATUS_COLOR.doing} 0 50%, transparent 50% 100%)`, boxShadow: `inset 0 0 0 1.5px ${STATUS_COLOR.doing}` }}
      />
    );
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: STATUS_COLOR[status] }} />;
}

export function StatusPill({ status, onClick, className, compact }: { status: TaskStatus; onClick?: () => void; className?: string; compact?: boolean }) {
  const t = useTranslations("labels.taskStatus");
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      onClick={onClick}
      className={cx(
        "inline-flex items-center gap-2 rounded-lg px-2 py-1 text-13 font-medium whitespace-nowrap text-muted transition",
        onClick && "cursor-pointer hover:bg-surface-2 hover:text-text",
        status === "blocked" && "!text-red",
        className,
      )}
    >
      <StatusDot status={status} size={compact ? 11 : 9} />
      <span className={compact ? "hidden sm:inline" : undefined}>{t(status)}</span>
    </Tag>
  );
}

export const PLATE_TONE: Record<number, string> = {
  1: "color-mix(in oklab, var(--text) 45%, var(--surface-2))",
  2: "var(--green)",
  3: "var(--blue)",
  5: "var(--yellow)",
  8: "var(--red)",
  13: "var(--ink)",
};
const PLATE_RADIUS: Record<number, number> = { 1: 30, 2: 34, 3: 38, 5: 42, 8: 46, 13: 49 };

export function WeightPlate({ value, size = 28, active = false, className }: { value: number | null; size?: number; active?: boolean; className?: string }) {
  if (!value) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden>
        <circle cx="50" cy="50" r="30" fill="none" stroke="var(--line-strong)" strokeWidth="5" strokeDasharray="8 7" />
      </svg>
    );
  }
  const r = PLATE_RADIUS[value] ?? 40;
  const tone = PLATE_TONE[value] ?? "var(--blue)";
  const face = Math.max(6, r - 10);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={cx("transition-transform", active && "scale-110", className)} aria-hidden>
      <circle cx="50" cy="50" r={r} fill={tone} />
      <circle cx="50" cy="50" r={r} fill="none" stroke={COLOR.black} strokeOpacity="0.28" strokeWidth="3" />
      <circle cx="50" cy="50" r={face} fill="none" stroke={COLOR.white} strokeOpacity="0.3" strokeWidth="2.5" />
      <circle cx="50" cy="50" r={face - 6} fill={COLOR.black} fillOpacity="0.12" />
      <path d={`M ${50 - r * 0.78} 50 A ${r * 0.78} ${r * 0.78} 0 0 1 50 ${50 - r * 0.78}`} fill="none" stroke={COLOR.white} strokeOpacity="0.45" strokeWidth="4" strokeLinecap="round" />
      <circle cx="50" cy="50" r={Math.min(21, face - 4)} fill={COLOR.black} fillOpacity="0.38" stroke={COLOR.black} strokeOpacity="0.25" strokeWidth="2" />
      {active && <circle cx="50" cy="50" r={r + 1.5} fill="none" stroke="var(--text)" strokeWidth="2.5" />}
    </svg>
  );
}

export function PlateNumber({ value, size = 44, active = false, className }: { value: number; size?: number; active?: boolean; className?: string }) {
  return (
    <span className={cx("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }}>
      <WeightPlate value={value} size={size} active={active} className="absolute inset-0" />
      <span
        className="num relative font-bold leading-none"
        style={{ fontSize: size * (value > 9 ? 0.25 : 0.3), color: COLOR.white }}
      >
        {value}
      </span>
    </span>
  );
}

export function WeightTotal({ points, className }: { points: number; className?: string }) {
  const t = useTranslations("ui");
  const on = points > 0;
  const plate = on ? "var(--text)" : "var(--faint)";
  return (
    <span
      className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full py-0.5 ps-2 pe-2.5", className)}
      style={{ background: "var(--surface)", boxShadow: "inset 0 0 0 0.5px var(--line-strong)" }}
      title={t("totalWeight")}
    >
      <svg width="30" height="16" viewBox="0 0 60 32" aria-hidden style={{ color: plate }}>
        <rect x="4" y="14" width="52" height="4" rx="2" fill="currentColor" opacity="0.55" />
        <rect x="9" y="4" width="5" height="24" rx="2.5" fill="currentColor" />
        <rect x="16" y="8" width="4" height="16" rx="2" fill="currentColor" opacity="0.7" />
        <rect x="46" y="4" width="5" height="24" rx="2.5" fill="currentColor" />
        <rect x="40" y="8" width="4" height="16" rx="2" fill="currentColor" opacity="0.7" />
      </svg>
      <span className="num text-12 font-bold leading-none" style={{ color: on ? "var(--text)" : "var(--faint)" }}>
        {points}
      </span>
    </span>
  );
}

export function PointsBadge({ points, className, size }: { points: number | null; className?: string; size?: number }) {
  const t = useTranslations("ui");
  if (size) {
    return points ? (
      <PlateNumber value={points} size={size} className={className} />
    ) : (
      <WeightPlate value={null} size={size} className={className} />
    );
  }
  return (
    <span className={cx("inline-flex items-center gap-1", className)} title={t("weight")}>
      <WeightPlate value={points} size={22} />
      <span className="num text-12 font-medium" style={{ color: points ? "var(--muted)" : "var(--faint)" }}>
        {points ?? "—"}
      </span>
    </span>
  );
}

export function Ring({
  value,
  size = 96,
  stroke = 6,
  color = "currentColor",
  track = "color-mix(in oklab, currentColor 14%, transparent)",
  secondary,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  secondary?: { value: number; color: string };
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const upTo = (v: number) => c * (1 - Math.min(100, Math.max(0, v)) / 100);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {secondary && secondary.value > 0 && (
          <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={secondary.color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c}
            initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: upTo(value + secondary.value) }} transition={{ duration: 1, ease: EASE.outQuint }} />
        )}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - Math.min(100, Math.max(0, value)) / 100) }}
          transition={{ duration: 1, ease: EASE.outQuint }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</span>
    </span>
  );
}

export function Segments({ total, filled, color = "currentColor", className }: { total: number; filled: number; color?: string; className?: string }) {
  return (
    <span className={cx("flex gap-1", className)}>
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className="h-[3px] flex-1 rounded-full" style={{ background: color, opacity: i < filled ? 0.95 : 0.22 }} />
      ))}
    </span>
  );
}

export function Bar({ value, color = "var(--text)", secondary, className }: { value: number; color?: string; secondary?: { value: number; color: string }; className?: string }) {
  const ease = { duration: 0.9, ease: EASE.outQuint };
  return (
    <span className={cx("flex h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)}>
      <motion.span className={cx("block h-full shrink-0", secondary && secondary.value > 0 ? "rounded-s-full" : "rounded-full")} style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.min(100, value)}%` }} transition={ease} />
      {secondary && secondary.value > 0 && (
        <motion.span className={cx("block h-full shrink-0 rounded-e-full", value <= 0 && "rounded-s-full")} style={{ background: secondary.color }} initial={{ width: 0 }}
          animate={{ width: `${Math.min(100 - Math.min(100, value), secondary.value)}%` }} transition={ease} />
      )}
    </span>
  );
}

export function Card({ className, children, style, ...rest }: ComponentProps<"div">) {
  return (
    <div {...rest} style={style} className={cx(SURFACE.card, "p-5", className)}>
      {children}
    </div>
  );
}

export function Poster({
  color,
  eyebrow,
  title,
  children,
  className,
  onClick,
  delay = 0,
}: {
  color: BrandColor;
  eyebrow?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  onClick?: () => void;
  delay?: number;
}) {
  const b = BRAND[color];
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay, ease: EASE.outQuint }}
      whileHover={onClick ? { y: -2 } : undefined}
      onClick={onClick}
      className={cx("relative overflow-hidden rounded-26 p-6", onClick && "cursor-pointer", className)}
      style={{ background: b.bg, color: b.fg }}
    >
      {eyebrow && <div className="eyebrow mb-0.5 flex items-center gap-1.5">{eyebrow}</div>}
      {title && <div className="display text-24">{title}</div>}
      {children}
    </motion.div>
  );
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="eyebrow text-muted">{eyebrow}</div>}
        <h2 className="display py-[0.1em] text-21">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function Button({ variant = "soft", className, ...rest }: { variant?: "solid" | "soft" | "ghost" | "blue" | "danger" } & ComponentProps<"button">) {
  const styles: Record<string, CSSProperties> = {
    solid: { background: "var(--text)", color: "var(--bg)" },
    blue: { background: "var(--blue)", color: COLOR.white },
    soft: { background: "var(--surface)", color: "var(--text)", boxShadow: "inset 0 0 0 0.5px var(--line-strong), 0 1px 2px rgba(0,0,0,.04)" },
    ghost: { background: "transparent", color: "var(--muted)" },
    danger: { background: "color-mix(in oklab, var(--red) 12%, transparent)", color: "var(--red)" },
  };
  return (
    <button
      {...rest}
      style={{ ...styles[variant], ...rest.style }}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-legacy-11 px-3.5 text-14 font-medium transition-[filter,transform,background] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40",
        variant === "ghost" ? "hover:bg-surface-2 hover:text-text" : "hover:brightness-[1.06]",
        className,
      )}
    />
  );
}

export function IconButton({ className, ...rest }: ComponentProps<"button">) {
  return (
    <button
      {...rest}
      className={cx("inline-flex h-9 w-9 items-center justify-center rounded-10 text-muted transition hover:bg-surface-2 hover:text-text active:scale-95", className)}
    />
  );
}

export function IconTile({ icon: Icon, color = "var(--muted)", size = 32 }: { icon: LucideIcon; color?: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-10"
      style={{ width: size, height: size, background: `color-mix(in oklab, ${color} 13%, transparent)`, color }}
    >
      <Icon size={size * 0.5} strokeWidth={1.75} />
    </span>
  );
}

export function Empty({ icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-20 border border-dashed border-line-strong px-6 py-10 text-center">
      <div className="mb-2">
        <IconTile icon={icon} size={44} />
      </div>
      <div className="display text-18">{title}</div>
      {text && <div className="text-sm text-muted">{text}</div>}
    </div>
  );
}

export const inputCls =
  "w-full rounded-12 border-[0.5px] border-line-strong bg-surface px-3.5 py-2 text-14 outline-none transition placeholder:text-faint focus:border-blue";

type SelectOption = { value: string; label: ReactNode; disabled: boolean };
const optionsOf = (children: ReactNode): SelectOption[] =>
  Children.toArray(children).flatMap((child) =>
    isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child) && child.type === "option"
      ? [{ value: String(child.props.value ?? child.props.children ?? ""), label: child.props.children, disabled: !!child.props.disabled }]
      : []);

export function Select({ wrapClassName, className, children, value, disabled, onChange, id, ...rest }: { wrapClassName?: string } & Omit<ComponentProps<"select">, "multiple" | "size">) {
  const options = useMemo(() => optionsOf(children), [children]);
  const current = String(value ?? "");
  const selected = options.find((o) => o.value === current);
  const uid = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<{ left: number; width: number; top?: number; bottom?: number; max: number } | null>(null);

  const place = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12, up = below < 200 && above > below;
    setBox({ left: r.left, width: r.width, max: Math.min(288, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!button.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false); };
    const openedAt = performance.now();
    const close = (e: Event) => { if (performance.now() - openedAt > 200 && !(e.target instanceof Node && list.current?.contains(e.target))) setOpen(false); };
    document.addEventListener("mousedown", away);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [open]);
  useEffect(() => {
    const l = list.current, el = l?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (!open || !l || !el) return;
    if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop - 4;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight + 4;
  }, [open, active, box]);

  const choose = (o: SelectOption) => {
    if (o.disabled) return;
    setOpen(false);
    button.current?.focus();
    if (o.value !== current) onChange?.({ target: { value: o.value }, currentTarget: { value: o.value } } as unknown as ChangeEvent<HTMLSelectElement>);
  };
  const step = (from: number, dir: 1 | -1) => {
    for (let n = 1; n <= options.length; n++) { const i = (from + dir * n + options.length * n) % options.length; if (!options[i].disabled) return i; }
    return from;
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === "Tab") return setOpen(false);
    const at = active >= 0 ? active : Math.max(0, options.findIndex((o) => o.value === current));
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      if (!open) { setActive(at); return setOpen(true); }
      setActive(e.key === "Home" ? step(-1, 1) : e.key === "End" ? step(options.length, -1) : step(at, e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!open) { setActive(at); return setOpen(true); }
      if (options[active]) choose(options[active]);
    }
  };

  return (
    <span className={cx("relative block", wrapClassName)}>
      <button ref={button} type="button" id={id} disabled={disabled} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? uid : undefined}
        aria-activedescendant={open && options[active] ? `${uid}-option-${active}` : undefined}
        aria-label={rest["aria-label"]} aria-labelledby={rest["aria-labelledby"]}
        aria-describedby={rest["aria-describedby"]} aria-invalid={rest["aria-invalid"]} aria-required={rest.required || rest["aria-required"]}
        onClick={() => { setActive(Math.max(0, options.findIndex((o) => o.value === current))); setOpen((o) => !o); }} onKeyDown={onKey}
        className={cx(inputCls, "flex cursor-pointer items-center text-start disabled:cursor-not-allowed disabled:opacity-50", open && "!border-blue", className)}>
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? ""}</span>
        <ChevronDown size={15} strokeWidth={1.8} aria-hidden className={cx("ms-2 shrink-0 text-faint transition", open && "rotate-180")} />
      </button>
      {open && box && createPortal(
        <motion.div ref={list} id={uid} role="listbox" aria-label={rest["aria-label"]} initial={{ opacity: 0, y: box.bottom !== undefined ? 4 : -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.12 }}
          style={{ position: "fixed", left: box.left, minWidth: box.width, top: box.top, bottom: box.bottom, maxHeight: box.max }}
          className={cx(SURFACE.menu, "z-banner overflow-y-auto")}>
          {options.map((o, i) => {
            const on = o.value === current;
            return (
              <div key={o.value} id={`${uid}-option-${i}`} data-i={i} role="option" aria-selected={on} aria-disabled={o.disabled} onMouseEnter={() => { if (!o.disabled) setActive(i); }} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}
                className={cx("flex min-h-9 cursor-pointer items-center gap-2.5 rounded-10 px-3 py-1.5 text-legacy-0.8438 transition", on ? "font-medium text-text" : "text-muted", active === i && !o.disabled && "bg-surface-overlay-hover !text-text", o.disabled && "cursor-not-allowed opacity-40")}>
                <span className="min-w-0 flex-1">{o.label}</span>
                {on && <Check size={14} strokeWidth={2.2} className="shrink-0 text-blue" />}
              </div>
            );
          })}
        </motion.div>,
        document.body,
      )}
    </span>
  );
}

/**
 * Segmented control styles. Each variant reproduces a control that existed before Segmented
 * covered it, so those screens keep their exact look. New controls should use "default".
 */
const SEGMENTED = {
  default: { group: "inline-flex max-w-full gap-0.5 overflow-x-auto rounded-12 bg-surface-2 p-0.5", item: "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-10 px-3.5 text-13 font-medium transition disabled:cursor-not-allowed disabled:opacity-40", on: "bg-surface text-text shadow-card hairline", off: "text-muted hover:text-text" },
  /** Settings tabs: a sliding highlight. */
  settingsTabs: { group: "flex gap-0.5 overflow-x-auto rounded-14 bg-surface-2 p-1", item: "relative h-9 shrink-0 flex-1 rounded-10 px-4 text-legacy-0.8438 font-medium whitespace-nowrap transition", on: "text-text", off: "text-muted hover:text-text", indicator: "absolute inset-0 rounded-10 bg-surface shadow-card hairline", label: "relative", labelOff: "" },
  /** Project section tabs on the coloured header: a sliding darker highlight. */
  projectTabs: { group: "flex min-w-0 max-w-full gap-1 overflow-x-auto", item: "relative rounded-10 px-4 py-2 text-14 font-medium whitespace-nowrap", on: "", off: "", indicator: "absolute inset-0 rounded-10 bg-black/15", label: "relative", labelOff: "opacity-75" },
  /** The app picker in the connect guide: icon over name, side by side from sm. */
  apps: { group: "grid grid-cols-3 gap-1 rounded-12 bg-surface-2 p-1", item: "flex min-w-0 flex-col items-center justify-center gap-1 rounded-legacy-9 px-1.5 py-1.5 text-legacy-0.78 font-medium transition sm:flex-row sm:gap-2 sm:px-2 sm:text-13", on: "bg-surface text-text shadow-card hairline", off: "text-muted hover:text-text" },
  /** The manual status picker in settings. */
  status: { group: "grid grid-cols-2 gap-1 rounded-12 bg-surface-2/70 p-1 sm:grid-cols-4", item: "flex min-h-9 items-center gap-2 rounded-legacy-9 px-2.5 text-start text-13 transition", on: "bg-surface font-medium text-text shadow-card", off: "text-muted hover:text-text" },
  /** The estimate method switch in planning. */
  method: { group: "flex rounded-12 bg-surface-2 p-0.5", item: "rounded-10 px-3.5 py-1.5 text-13 font-medium", on: "bg-surface shadow-card", off: "text-muted" },
  /** Two equal halves (the project mark picker). */
  halves: { group: "grid grid-cols-2 gap-0.5 rounded-12 bg-surface-2 p-0.5", item: "min-h-10 rounded-10 px-2 text-13 font-medium transition", on: "hairline bg-surface text-text shadow-card", off: "text-muted hover:text-text" },
} as const satisfies Record<string, { group: string; item: string; on: string; off: string; indicator?: string; label?: string; labelOff?: string }>;

const SEGMENTED_ROLE = {
  /** Buttons with aria-pressed in a group. */
  pressed: { group: "group", item: undefined, state: "aria-pressed" },
  /** Tabs in a tablist; pair it with a role="tabpanel". */
  tabs: { group: "tablist", item: "tab", state: "aria-selected" },
  /** Radios in a radiogroup. */
  radio: { group: "radiogroup", item: "radio", state: "aria-checked" },
} as const;

/**
 * One choice out of a few, as a row of buttons. `variant` picks the look and `kind` the ARIA
 * pattern. With an indicator variant, pass `layoutId` so the highlight slides between options.
 */
export function Segmented<T extends string | boolean | null>({ value, onChange, options, label, className, variant = "default", kind = "pressed", layoutId }: {
  value: T; onChange: (value: T) => void; label: string; className?: string;
  options: { value: T; label: ReactNode; count?: number; disabled?: boolean }[];
  variant?: keyof typeof SEGMENTED; kind?: keyof typeof SEGMENTED_ROLE; layoutId?: string;
}) {
  const v: { group: string; item: string; on: string; off: string; indicator?: string; label?: string; labelOff?: string } = SEGMENTED[variant];
  const r = SEGMENTED_ROLE[kind];
  return (
    <div role={r.group} aria-label={label} className={cx(v.group, className)}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button type="button" key={String(o.value)} role={r.item} disabled={o.disabled} {...{ [r.state]: on }} onClick={() => onChange(o.value)}
            className={cx(v.item, on ? v.on : v.off)}>
            {v.indicator && on && <motion.span layoutId={layoutId} className={v.indicator} transition={SPRING.indicator} />}
            {v.label !== undefined ? <span className={cx(v.label, !on && v.labelOff)}>{o.label}</span> : o.label}
            {o.count !== undefined && <span className={cx("num text-12", on ? "text-muted" : "text-faint")}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("motion-safe:animate-pulse rounded-10 bg-surface-2", className)} />;
}
