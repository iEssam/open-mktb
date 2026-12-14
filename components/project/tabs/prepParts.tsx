"use client";

import { Check, Minus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { Popover } from "@/components/ui/Pickers";
import { COLOR } from "@/lib/design/tokens";
import { MENU_ITEM } from "@/components/ui/MenuItem";


export type Option = { key: string; label: string; icon?: ReactNode; on: boolean; run: () => void };

export function MenuButton({ label, trigger, triggerClass, options, custom, width, scrollable }: {
  label: string; trigger: ReactNode; triggerClass?: string; options?: Option[]; custom?: (close: () => void) => ReactNode; width: number; scrollable?: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const height = custom ? 130 : Math.min(300, (options?.length ?? 0) * 38 + 16);
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((o) => !o)}
        className={cx("inline-flex shrink-0 items-center gap-1.5 transition", open && "bg-surface-2 ring-2 ring-blue/30", triggerClass)}>
        {trigger}
      </button>
      <Popover anchor={btn} open={open} onClose={close} width={width} height={height} scrollable={scrollable} label={label}>
        {custom
          ? custom(close)
          : options?.map((o) => (
              <button key={o.key} type="button" role="menuitem" onClick={() => { o.run(); close(); }}
                className={cx(MENU_ITEM.option, o.on && "font-medium")}>
                {o.icon}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.on && <Check size={14} className="shrink-0 text-blue" />}
              </button>
            ))}
      </Popover>
    </>
  );
}

export function Checkbox({ checked, mixed, onChange, label }: { checked: boolean; mixed?: boolean; onChange: (shift: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={mixed ? "mixed" : checked} aria-label={label} onClick={(e) => onChange(e.shiftKey)}
      className="grid size-7 place-items-center rounded-8 hover:bg-surface-2">
      <span className="grid size-[18px] place-items-center rounded-6 border transition" style={{ background: checked || mixed ? "var(--blue)" : "transparent", borderColor: checked || mixed ? "var(--blue)" : "var(--line-strong)" }}>
        {checked ? <Check size={12} color={COLOR.white} strokeWidth={3} /> : mixed ? <Minus size={12} color={COLOR.white} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}

export function FilterChip({ on, onClick, count, children }: { on: boolean; onClick: () => void; count: number; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={!on && count === 0}
      className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border-[0.5px] px-3 text-12 font-medium transition disabled:opacity-40", on ? "border-yellow/50 bg-yellow/15 text-yellow" : "border-line-strong text-muted hover:text-text")}>
      {children} <span className="num">{count}</span>
    </button>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded-legacy-5 border-[0.5px] border-line-strong bg-surface-2 px-1 py-px font-sans text-11 text-muted" dir="ltr">{children}</kbd>;
export const Sep = () => <span className="mx-0.5 h-5 w-px bg-line-strong" aria-hidden />;
