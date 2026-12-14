import { useEffect, useRef } from "react";

/** True if an element between `target` and `root` can still scroll in the direction of `dy` (positive = down). */
function canScrollInside(target: EventTarget | null, root: HTMLElement, dy: number): boolean {
  for (let n = target instanceof HTMLElement ? target : null; n && n !== root; n = n.parentElement) {
    const overflowY = getComputedStyle(n).overflowY;
    if (!/(auto|scroll)/.test(overflowY) || n.scrollHeight <= n.clientHeight) continue;
    if (dy < 0 ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1) return true;
  }
  return false;
}

/**
 * Stops wheel and touch scrolling from reaching the page behind a modal overlay (iOS Safari chains scrolling
 * to the page when the touch starts outside a scroller or the scroller is at its end). Scrollers inside the
 * overlay keep working. Does not hide the page scrollbar, so the layout does not shift.
 */
export function holdPageBehind(root: HTMLElement): () => void {
  let lastY = 0;
  const wheel = (e: WheelEvent) => { if (!canScrollInside(e.target, root, e.deltaY)) e.preventDefault(); };
  const start = (e: TouchEvent) => { lastY = e.touches[0]?.clientY ?? 0; };
  const move = (e: TouchEvent) => {
    const y = e.touches[0]?.clientY ?? lastY;
    const dy = lastY - y;
    lastY = y;
    if (e.touches.length === 1 && !canScrollInside(e.target, root, dy)) e.preventDefault();
  };
  root.addEventListener("wheel", wheel, { passive: false });
  root.addEventListener("touchstart", start, { passive: true });
  root.addEventListener("touchmove", move, { passive: false });
  return () => {
    root.removeEventListener("wheel", wheel);
    root.removeEventListener("touchstart", start);
    root.removeEventListener("touchmove", move);
  };
}

export function useHoldPageBehind<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => (ref.current ? holdPageBehind(ref.current) : undefined), []);
  return ref;
}

/** Ref callback form for overlays that mount conditionally: `<motion.div ref={holdPageRef} className="fixed inset-0 ...">`. */
export const holdPageRef = (el: HTMLElement | null) => (el ? holdPageBehind(el) : undefined);
