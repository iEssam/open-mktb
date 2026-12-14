"use client";

import { create } from "zustand";
import { DEMO_MODE } from "../mode";

export type LoadPhase = "idle" | "core" | "full";

export const useLoadState = create<{ phase: LoadPhase; set: (p: LoadPhase) => void }>((set) => ({
  phase: "idle",
  set: (phase) => set({ phase }),
}));

export const useFullyLoaded = (): boolean => {
  const phase = useLoadState((s) => s.phase);
  return DEMO_MODE || phase === "full";
};

export const loadRetryDelay = (attempt: number) => Math.min(60_000, 2000 * 2 ** Math.max(0, attempt));
