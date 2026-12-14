"use client";

import { lazy, Suspense } from "react";

const NotFoundView = lazy(() => import("@/components/marketing/NotFoundView"));

export default function NotFound() {
  return <Suspense><NotFoundView /></Suspense>;
}
