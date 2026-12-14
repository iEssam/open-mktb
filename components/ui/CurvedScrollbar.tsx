"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { useLocale, useTranslations } from "next-intl";
import { dirOf } from "@/i18n/config";

interface Geometry {
  width: number;
  height: number;
  path: string;
  length: number;
  thumb: number;
  offset: number;
  maximum: number;
  percent: number;
}

export function CurvedScrollbar({ viewportRef, controls, label, minWidth = 1280 }: { viewportRef: RefObject<HTMLDivElement | null>; controls: string; label?: string; minWidth?: number }) {
  const rtl = dirOf(useLocale()) === "rtl";
  const t = useTranslations("common");
  const pathRef = useRef<SVGPathElement>(null);
  const drag = useRef<{ pointerId: number; grab: number } | null>(null);
  const samples = useRef<{ x: number; y: number; distance: number }[]>([]);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const card = viewport?.parentElement;
    if (!viewport || !card) return;
    const desktop = window.matchMedia(`(min-width: ${minWidth}px)`);
    const measure = () => {
      const maximum = viewport.scrollHeight - viewport.clientHeight;
      const enabled = desktop.matches && maximum > 1;
      viewport.classList.toggle("curved-scroll-ready", enabled);
      if (!enabled) {
        setGeometry(null);
        return;
      }
      const height = card.clientHeight;
      const inset = 5;
      const style = getComputedStyle(card);
      const top = Math.min(Math.max(inset, parseFloat(rtl ? style.borderTopLeftRadius : style.borderTopRightRadius) || 0), height / 2);
      const bottom = Math.min(Math.max(inset, parseFloat(rtl ? style.borderBottomLeftRadius : style.borderBottomRightRadius) || 0), height / 2);
      const topRadius = top - inset;
      const bottomRadius = bottom - inset;
      const path = `M ${top} ${inset} ${topRadius ? `A ${topRadius} ${topRadius} 0 0 0 ${inset} ${top}` : ""} V ${height - bottom} ${bottomRadius ? `A ${bottomRadius} ${bottomRadius} 0 0 0 ${bottom} ${height - inset}` : ""}`;
      const length = Math.max(1, height - top - bottom + Math.PI * (topRadius + bottomRadius) / 2);
      const thumb = Math.min(length, Math.max(36, length * viewport.clientHeight / viewport.scrollHeight));
      const progress = Math.max(0, Math.min(1, viewport.scrollTop / maximum));
      setGeometry({ width: Math.max(top, bottom) + 8, height, path, length, thumb, offset: progress * (length - thumb), maximum, percent: Math.round(progress * 100) });
    };
    const observer = new ResizeObserver(measure);
    const updatePosition = () => {
      setGeometry((previous) => {
        if (!previous) return previous;
        const progress = Math.max(0, Math.min(1, viewport.scrollTop / previous.maximum));
        return { ...previous, offset: progress * (previous.length - previous.thumb), percent: Math.round(progress * 100) };
      });
    };
    observer.observe(card);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    viewport.addEventListener("scroll", updatePosition, { passive: true });
    desktop.addEventListener("change", measure);
    measure();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", updatePosition);
      desktop.removeEventListener("change", measure);
      viewport.classList.remove("curved-scroll-ready");
    };
  }, [viewportRef, minWidth, rtl]);

  useEffect(() => {
    const path = pathRef.current;
    if (!path || !geometry) return;
    samples.current = Array.from({ length: 161 }, (_, index) => {
      const distance = geometry.length * index / 160;
      const point = path.getPointAtLength(distance);
      return { x: point.x, y: point.y, distance };
    });
  }, [geometry?.path, geometry?.length]);

  if (!geometry) return null;

  const distanceAt = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - bounds.left;
    const x = rtl ? localX : geometry.width - localX;
    const y = event.clientY - bounds.top;
    let nearest = samples.current[0];
    let best = Infinity;
    for (const point of samples.current) {
      const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
      if (distance < best) { best = distance; nearest = point; }
    }
    return nearest?.distance ?? 0;
  };

  const scrollToOffset = (offset: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const travel = geometry.length - geometry.thumb;
    viewport.scrollTop = travel > 0 ? Math.max(0, Math.min(1, offset / travel)) * geometry.maximum : 0;
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const targets: Record<string, number> = {
      ArrowDown: viewport.scrollTop + 40,
      ArrowUp: viewport.scrollTop - 40,
      PageDown: viewport.scrollTop + viewport.clientHeight * 0.9,
      PageUp: viewport.scrollTop - viewport.clientHeight * 0.9,
      Home: 0,
      End: geometry.maximum,
    };
    if (!(event.key in targets)) return;
    event.preventDefault();
    viewport.scrollTop = targets[event.key];
  };

  const release = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <svg
      className="curved-scrollbar"
      data-dragging={dragging || undefined}
      width={geometry.width}
      height={geometry.height}
      role="scrollbar"
      aria-label={label ?? t("scrollTasks")}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={geometry.percent}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        const distance = distanceAt(event);
        const onThumb = distance >= geometry.offset && distance <= geometry.offset + geometry.thumb;
        const grab = onThumb ? distance - geometry.offset : geometry.thumb / 2;
        drag.current = { pointerId: event.pointerId, grab };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        scrollToOffset(distance - grab);
      }}
      onPointerMove={(event) => {
        if (drag.current?.pointerId === event.pointerId) scrollToOffset(distanceAt(event) - drag.current.grab);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <g transform={rtl ? undefined : `translate(${geometry.width} 0) scale(-1 1)`}>
        <path ref={pathRef} d={geometry.path} className="curved-scrollbar-track" />
        <path d={geometry.path} className="curved-scrollbar-thumb" strokeDasharray={`${geometry.thumb} ${geometry.length}`} strokeDashoffset={-geometry.offset} />
      </g>
    </svg>
  );
}
