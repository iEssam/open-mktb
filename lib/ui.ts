"use client";

import { create } from "zustand";
import type catalog from "@/messages/ar.json";

export interface ToastAction {
  label: string;
  run: () => void;
}

interface UI {
  openTaskId: string | null;
  openTask: (id: string | null) => void;
  commandOpen: boolean;
  openCommand: () => void;
  closeCommand: () => void;
  toggleCommand: () => void;
  toast: ({ id: number; action?: ToastAction } & ({text: string; key?: never} | {key: keyof typeof catalog.toast; text?: never})) | null;
  say: (text: string, action?: ToastAction) => void;
  sayKey: (key: keyof typeof catalog.toast) => void;
  dismissToast: () => void;
  confirm: ConfirmRequest | null;
  ask: (request: ConfirmRequest) => void;
  closeConfirm: () => void;
}

export interface ConfirmRequest {
  title: string;
  body?: string;
  confirmLabel: string;
  danger?: boolean;
  pendingLabel?: string;
  errorLabel?: string;
  onConfirm: () => void | Promise<void>;
}

export const useUI = create<UI>((set) => ({
  openTaskId: null,
  openTask: (id) => set({ openTaskId: id }),
  commandOpen: false,
  openCommand: () => set({ commandOpen: true }),
  closeCommand: () => set({ commandOpen: false }),
  toggleCommand: () => set((s) => ({ commandOpen: !s.commandOpen })),
  toast: null,
  say: (text, action) => set({ toast: { id: Date.now(), text, action } }),
  sayKey: (key) => set({ toast: { id: Date.now(), key } }),
  dismissToast: () => set({ toast: null }),
  confirm: null,
  ask: (request) => set({ confirm: request }),
  closeConfirm: () => set({ confirm: null }),
}));
