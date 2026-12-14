"use client";

import { isComposingKey } from "@/lib/keyboard";
import { CurvedScrollArea } from "./CurvedScrollArea";

import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx, inputCls } from "@/components/ui";
import { useTranslations } from "next-intl";
import { EASE } from "@/lib/design/tokens";

export type SelectOption = { value: string; label: string; leading?: ReactNode; separated?: boolean; group?: string };

export function Select({ value, onChange, options: all, className, searchable, searchPlaceholder, iconOnly, compact, "aria-label": ariaLabel }: { value: string; onChange: (v: string) => void; options: SelectOption[]; className?: string; searchable?: boolean; searchPlaceholder?: string; iconOnly?: boolean; compact?: boolean; "aria-label"?: string }) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  const current = all.find((o) => o.value === value) ?? all[0];
  const norm = (text: string) => text.toLowerCase().replace(/_/g, " ");
  const options = searchable && query.trim() ? all.filter((o) => norm(`${o.label} ${o.value}`).includes(norm(query.trim()))).map((o) => ({ ...o, separated: false })) : all;

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const rem = compact ? parseFloat(getComputedStyle(document.documentElement).fontSize) : 16;
    const rowH = compact ? 2 * rem : iconOnly ? 48 : 40;
    const paddingAndBorder = compact ? Math.ceil(rem / 2) + 2 : 12;
    const wantH = Math.min(all.length * rowH + paddingAndBorder + all.filter((o) => o.separated).length * 28 + (searchable ? 52 : 0), searchable ? 380 : 320);
    const width = iconOnly ? Math.max(r.width, compact ? 148 : 176) : r.width;
    const rtl = getComputedStyle(btn.current!).direction === "rtl";
    const left = iconOnly ? Math.min(Math.max(8, rtl ? r.right - width : r.left), window.innerWidth - width - 8) : r.left;
    if (!searchable && wantH <= window.innerHeight - 16) {
      let top = r.bottom + 6;
      if (top + wantH > window.innerHeight - 8) top = r.top - 6 - wantH;
      if (top < 8) top = Math.max(8, window.innerHeight - 8 - wantH);
      setPos({ left, width, top, maxH: wantH });
      return;
    }
    const down = below >= wantH || below >= above;
    setPos({ left, width, ...(down ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }), maxH: Math.max(120, Math.min(wantH, down ? below : above)) });
  }, [all, searchable, iconOnly, compact]);

  const show = () => {
    setQuery("");
    setActive(Math.max(0, all.findIndex((o) => o.value === value)));
    place();
    setOpen(true);
  };
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    btn.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const close = (e: Event) => {
      if (list.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", down);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", down);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const option = list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    const viewport = option?.closest<HTMLElement>(".curved-scroll-viewport");
    if (!option || !viewport) return;
    const item = option.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    if (item.top < bounds.top) viewport.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) viewport.scrollTop += item.bottom - bounds.bottom;
  }, [active, open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (isComposingKey(e.nativeEvent)) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Home" || e.key === "End") {
      if (e.currentTarget instanceof HTMLInputElement) return;
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : options.length - 1);
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault();
      if (options[active]) pick(options[active].value);
    } else if (e.key === "Tab") {
      btn.current?.focus();
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && !searchable && options[active] ? `${id}-option-${active}` : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        title={iconOnly ? current?.label : undefined}
        className={iconOnly
          ? cx("flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-10 text-muted outline-none transition hover:bg-surface-2 hover:text-text aria-expanded:text-text focus-visible:ring-3 focus-visible:ring-blue/25", open && "bg-surface-2", className)
          : cx(inputCls, "flex items-center gap-2.5 text-start", open && "!border-blue", className)}
      >
        {iconOnly ? <span className="grid size-5 shrink-0 place-items-center">{current?.leading}</span> : current?.leading}
        {!iconOnly && <span className={cx("min-w-0 flex-1 truncate", !value && "text-muted")}>{current?.label}</span>}
        {!iconOnly && <ChevronDown size={16} strokeWidth={1.8} className={cx("shrink-0 text-faint transition", open && "rotate-180")} />}
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={list}
                initial={{ opacity: 0, y: pos.top !== undefined ? -4 : 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
                transition={{ duration: 0.16, ease: EASE.outQuint }}
                style={{ position: "fixed", left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
                className="z-popover flex flex-col overflow-hidden rounded-14 border-[0.5px] border-line-strong bg-surface-overlay shadow-floating"
              >
                {searchable && (
                  <div className="flex shrink-0 items-center gap-2 border-b-[0.5px] border-line px-3">
                    <Search size={15} strokeWidth={1.8} className="shrink-0 text-faint" />
                    <input
                      autoFocus
                      dir="auto"
                      value={query}
                      onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                      onKeyDown={onKey}
                      placeholder={searchPlaceholder ?? t("search")}
                      aria-label={searchPlaceholder ?? t("search")}
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={open}
                      aria-controls={id}
                      aria-activedescendant={options[active] ? `${id}-option-${active}` : undefined}
                      className="h-11 min-w-0 flex-1 border-0 bg-transparent text-14 !shadow-none !outline-none placeholder:text-faint"
                    />
                  </div>
                )}
                {searchable && !options.length && <p className="px-4 py-3 text-13 text-faint">{t("noMatches")}</p>}
                <CurvedScrollArea label={ariaLabel ?? t("options")} viewportClassName="p-1" viewportProps={{ id, role: "listbox", tabIndex: -1 }}>
                  {options.map((o, i) => {
                    const selected = o.value === value;
                    return (
                      <div key={o.value} role="presentation">
                      {o.separated && (
                        <div role="presentation" className="mx-2 mt-1 mb-1 border-t-[0.5px] border-line pt-2 text-11 font-medium text-faint">{o.group}</div>
                      )}
                      <button
                        type="button"
                        role="option"
                        id={`${id}-option-${i}`}
                        tabIndex={-1}
                        aria-selected={selected}
                        data-i={i}
                        onMouseEnter={() => setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(o.value)}
                        className={cx(
                          "flex w-full items-center rounded-10 text-start transition-colors",
                          compact ? "h-8 gap-1.5 px-2 text-13" : "gap-2.5 px-3",
                          !compact && (iconOnly ? "min-h-11 py-2.5 text-15" : "py-2 text-14"),
                          selected ? "bg-blue/10 font-medium" : i === active ? "bg-surface-overlay-hover text-muted" : "text-muted",
                        )}
                      >
                        {o.leading && <span className={cx("grid shrink-0 place-items-center", compact ? "size-4" : "size-5")}>{o.leading}</span>}
                        <span className={cx("min-w-0 flex-1 truncate", selected && "text-text")}>{o.label}</span>
                        {selected && <Check size={15} strokeWidth={2.2} className="shrink-0 text-blue" />}
                      </button>
                      </div>
                    );
                  })}
                </CurvedScrollArea>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
