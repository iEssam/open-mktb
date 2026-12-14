"use client";

import { create } from "zustand";
import { useStore } from "../store";
import { completeApproval, getStatus, type CryptoStatus } from "./devices";
import { cryptoSupported } from "./keystore";
import { cryptoCtx } from "./runtime";
import { CryptoError, type CryptoErrorCode } from "./cryptoErrors";

export { cryptoCtx };

export type UiCryptoStatus = CryptoStatus | "loading" | "unsupported";

export const useCrypto = create<{ status: UiCryptoStatus; error: string | null; errorCode: CryptoErrorCode | null; refresh: () => Promise<void>; setStatus: (s: UiCryptoStatus) => void }>((set) => ({
  status: "loading",
  error: null,
  errorCode: null,
  setStatus: (status) => set({ status }),
  async refresh() {
    const userId = useStore.getState().currentUserId;
    if (!userId) return set({ status: "loading" });
    try {
      if (!(await cryptoSupported())) return set({ status: "unsupported", error: null, errorCode: null });
      let status = await getStatus(cryptoCtx(userId));
      if (status === "pending") status = await completeApproval(cryptoCtx(userId));
      set({ status, error: null, errorCode: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), errorCode: e instanceof CryptoError ? e.code : null });
    }
  },
}));
