"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

const QUERY = "(hover: hover) and (pointer: fine) and (forced-colors: none)";
const INSET = 4;
const MIN_THUMB = 40;

export function PageScrollbar() {
  const thumb = useRef<HTMLDivElement>(null);
  const metrics = useRef({ max: 0, travel: 0 });
  const drag = useRef<{ pointerId: number; y: number; scroll: number } | null>(null);
  const [size, setSize] = useState(0);
  const [active, setActive] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia(QUERY);
    let frame = 0;
    let pending = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;

    const place = () => {
      frame = 0;
      const { max, travel } = metrics.current;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (thumb.current) thumb.current.style.transform = `translateY(${INSET + progress * travel}px)`;
    };
    const measure = () => {
      const viewport = window.innerHeight;
      const height = root.scrollHeight;
      const max = height - viewport;
      if (max <= 1) {
        metrics.current = { max: 0, travel: 0 };
        setSize(0);
        return;
      }
      const track = viewport - INSET * 2;
      const next = Math.min(track, Math.max(MIN_THUMB, (track * viewport) / height));
      metrics.current = { max, travel: track - next };
      setSize(next);
      place();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(place);
      setActive(true);
      clearTimeout(idle);
      idle = setTimeout(() => setActive(false), 900);
    };

    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; measure(); });
    };
    const observer = new ResizeObserver(schedule);
    const mutations = new MutationObserver(schedule);
    const stop = () => {
      observer.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(pending);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      pending = 0;
      frame = 0;
      drag.current = null;
      root.classList.remove("page-scrollbar");
    };
    const configure = () => {
      if (!media.matches) {
        stop();
        setSize(0);
        setActive(false);
        setDragging(false);
        return;
      }
      root.classList.add("page-scrollbar");
      observer.observe(root);
      observer.observe(document.body);
      mutations.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", schedule);
      schedule();
    };
    media.addEventListener("change", configure);
    configure();
    return () => {
      media.removeEventListener("change", configure);
      stop();
    };
  }, []);

  if (!size) return null;

  const onTrackDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.target === thumb.current) return;
    event.preventDefault();
    const { max, travel } = metrics.current;
    const y = event.clientY - INSET - size / 2;
    const target = travel > 0 ? Math.min(1, Math.max(0, y / travel)) * max : 0;
    window.scrollTo({ top: target, behavior: "smooth" });
  };

  const onThumbDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, y: event.clientY, scroll: window.scrollY };
    setDragging(true);
  };
  const onThumbMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const { max, travel } = metrics.current;
    if (travel <= 0) return;
    window.scrollTo({ top: current.scroll + ((event.clientY - current.y) * max) / travel, behavior: "instant" });
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className="page-scrollbar-track" data-active={active || undefined} data-dragging={dragging || undefined} aria-hidden onPointerDown={onTrackDown}>
      <div
        ref={thumb}
        className="page-scrollbar-thumb"
        style={{ height: size }}
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={release}
        onPointerCancel={release}
      />
    </div>
  );
}
