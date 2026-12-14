"use client";

import { lazy, Suspense, type ReactNode } from "react";

const Providers = lazy(() => import("./Providers").then(module => ({ default: module.Providers })));

export function ProductRuntime({ children }: { children: ReactNode }) {
  return <Suspense><Providers>{children}</Providers></Suspense>;
}
