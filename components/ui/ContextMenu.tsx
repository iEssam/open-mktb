"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useContextMenu } from "@/lib/contextMenu";
import { useLocale } from "next-intl";
import { usePathname } from "next/navigation";
import { dirOf } from "@/i18n/config";
import { MENU_TONE, MenuItem } from "./MenuItem";

export function ContextMenu() {
  const menu = useContextMenu((s) => s.menu);
  const rtl = dirOf(useLocale()) === "rtl";
  const close = useContextMenu((s) => s.close);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const { width, height } = ref.current.getBoundingClientRect();
    const pad = 8;
    let left = rtl ? menu.x - width : menu.x;
    if (left < pad || left + width > innerWidth - pad) left = rtl ? menu.x : menu.x - width;
    left = Math.max(pad, Math.min(left, innerWidth - width - pad));
    let top = menu.y;
    if (top + height > innerHeight - pad) top = Math.max(pad, innerHeight - height - pad);
    setPos({ left, top });
  }, [menu, rtl]);

  // Close on any navigation route change.
  const pathname = usePathname();
  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (!menu) return;
    // Capture phase so handlers that stopPropagation (tabs, drag handles, dialogs) can't swallow it.
    const outside = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const opts = { capture: true } as const;
    const evs = ["pointerdown", "mousedown", "touchstart", "click", "auxclick", "contextmenu", "wheel"] as const;
    // Defer so the contextmenu event that opened this menu doesn't immediately close it.
    const t = setTimeout(() => evs.forEach((n) => window.addEventListener(n, outside, opts)), 0);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    window.addEventListener("popstate", close);
    document.addEventListener("visibilitychange", close);
    return () => {
      clearTimeout(t);
      evs.forEach((n) => window.removeEventListener(n, outside, opts));
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("popstate", close);
      document.removeEventListener("visibilitychange", close);
    };
  }, [menu, close]);

  return (
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={ref}
          key={`${menu.x}-${menu.y}`}
          role="menu"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: pos ? 1 : 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
          transition={{ duration: 0.12 }}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-menu w-60 rounded-14 border-[0.5px] border-line-strong bg-surface-overlay p-1 shadow-floating"
          style={{ left: pos?.left ?? menu.x, top: pos?.top ?? menu.y, transformOrigin: rtl ? "top right" : "top left" }}
        >
          {menu.items.map((it, i) => {
            if (it.kind === "separator") return <div key={i} className="mx-2 my-1 h-px bg-line" />;
            if (it.kind === "label")
              return (
                <div key={i} className="truncate px-3 pt-1.5 pb-1 text-legacy-0.72 font-medium text-faint">
                  {it.label}
                </div>
              );
            if (it.kind === "custom") return <div key={i}>{it.render(close)}</div>;
            const Icon = it.icon;
            return (
              <MenuItem
                variant="context"
                key={i}
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  close();
                  it.onClick();
                }}
                className={it.danger ? MENU_TONE.danger : "text-text hover:bg-surface-overlay-hover"}
              >
                {Icon && <Icon size={15} strokeWidth={1.8} className={it.danger ? "" : "text-muted"} />}
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint && <span className="text-legacy-0.72 text-faint">{it.hint}</span>}
              </MenuItem>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
