"use client";

import type { LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { create } from "zustand";

export type MenuItem =
  | { kind?: "action"; label: string; icon?: LucideIcon; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }
  | { kind: "label"; label: string }
  | { kind: "separator" }
  | { kind: "custom"; render: (close: () => void) => ReactNode };

interface MenuState {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  open: (x: number, y: number, items: MenuItem[]) => void;
  close: () => void;
}

export const useContextMenu = create<MenuState>((set) => ({
  menu: null,
  open: (x, y, items) => set({ menu: { x, y, items } }),
  close: () => set({ menu: null }),
}));

export function menuHandler(build: () => MenuItem[]) {
  return (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    useContextMenu.getState().open(e.clientX, e.clientY, build());
  };
}
