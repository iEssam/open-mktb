"use client";

import { create } from "zustand";

export const useStorageStatus = create<{ error: "readFailed" | null; preferencesFailed: boolean; demoSaveFailed: boolean }>(() => ({ error: null, preferencesFailed: false, demoSaveFailed: false }));
