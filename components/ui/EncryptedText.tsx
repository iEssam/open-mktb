"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

const GLYPHS = "0123456789abcdefABCDEF+/=#%&";
const ENCRYPT_MS = 650;
const HOLD_MS = 450;
const DECRYPT_MS = 900;

const noise = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

export function EncryptedText({ text, active, className, mode = "cycle" }: { text: string; active: boolean; className?: string; mode?: "cycle" | "decrypt" }) {
  const [shown, setShown] = useState(() => (mode === "decrypt" && active && typeof window !== "undefined" ? [...text].map((c) => (c === " " ? c : noise())).join("") : text));
  const [busy, setBusy] = useState(() => mode === "decrypt" && active && typeof window !== "undefined");
  const first = useRef(true);

  useEffect(() => {
    if (mode === "decrypt") {
      if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(text); setBusy(false); return; }
      const chars = [...text], n = chars.length, start = performance.now();
      let raf = 0;
      setBusy(true);
      const frame = (now: number) => {
        const wave = ((now - start) / DECRYPT_MS) * n;
        if (wave >= n) { setShown(text); setBusy(false); return; }
        setShown(chars.map((c, i) => (c === " " || i < wave ? c : noise())).join(""));
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
    }
    if (first.current) {
      first.current = false;
      return;
    }
    setShown(text);
    setBusy(false);
    if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const chars = [...text];
    const n = chars.length;
    const start = performance.now();
    let raf = 0;
    setBusy(true);
    const frame = (now: number) => {
      const t = now - start;
      let out: string;
      if (t < ENCRYPT_MS) {
        const wave = (t / ENCRYPT_MS) * n;
        out = chars.map((c, i) => (c === " " ? c : i < wave ? noise() : c)).join("");
      } else if (t < ENCRYPT_MS + HOLD_MS) {
        out = chars.map((c) => (c === " " ? c : noise())).join("");
      } else if (t < ENCRYPT_MS + HOLD_MS + DECRYPT_MS) {
        const wave = ((t - ENCRYPT_MS - HOLD_MS) / DECRYPT_MS) * n;
        out = chars.map((c, i) => (c === " " || i < wave ? c : noise())).join("");
      } else {
        setShown(text);
        setBusy(false);
        return;
      }
      setShown(out);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active, text, mode]);

  return (
    <span className={cx("relative block", className)}>
      <span className="invisible block">{text}</span>
      <span aria-hidden className={cx("absolute inset-0 block overflow-hidden transition-colors", busy && "num text-green")} dir={busy ? "ltr" : undefined}>
        {shown}
      </span>
    </span>
  );
}
