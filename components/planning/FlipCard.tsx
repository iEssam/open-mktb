"use client";

import { motion } from "motion/react";
import { Check } from "lucide-react";
import { cx } from "@/components/ui";
import type { Points } from "@/lib/types";
import { COLOR, SPRING } from "@/lib/design/tokens";

export function FlipCard({ value, revealed, mine, voted }: { value?: Points; revealed: boolean; mine: boolean; voted?: boolean }) {
  const filled = !!value || !!voted;
  return (
    <div className="h-[84px] w-[60px]" style={{ perspective: 600 }}>
      <motion.div
        className="relative h-full w-full"
        style={{ transformStyle: "preserve-3d" }}
        animate={{ rotateY: revealed && value ? 180 : 0, y: filled ? 0 : 6 }}
        transition={{ ...SPRING.flip, delay: revealed ? Math.random() * 0.25 : 0 }}
      >
        <div
          className={cx("absolute inset-0 flex items-center justify-center rounded-14 border-2 text-22", filled ? "border-white/40" : "border-dashed border-white/40")}
          style={{
            backfaceVisibility: "hidden",
            background: filled ? `repeating-linear-gradient(45deg, ${COLOR.charcoal} 0 6px, ${COLOR.charcoal2} 6px 12px)` : "transparent",
            color: COLOR.white,
          }}
        >
          {filled ? (mine && value ? <span className="num text-16 font-medium opacity-80">{value}</span> : <Check size={18} strokeWidth={2.4} />) : <span className="text-14 opacity-60">…</span>}
        </div>
        <div
          className="num absolute inset-0 flex items-center justify-center rounded-14 bg-white text-28 font-bold text-ink shadow-lg"
          style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
        >
          {value}
        </div>
      </motion.div>
    </div>
  );
}
