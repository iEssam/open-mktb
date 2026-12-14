"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui";
import { LocaleSwitcher } from "@/components/shell/LocaleSwitcher";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
        <div className="flex items-center justify-between gap-4"><Logo size={32} /><LocaleSwitcher /></div>
        <h1 className="display mt-8 text-32" style={{ lineHeight: 1.3 }}>
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-15 leading-7 text-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </motion.div>
    </main>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-13 font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-12 text-faint">{hint}</span>}
    </label>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-12 px-3.5 py-2.5 text-13 font-medium" style={{ background: "color-mix(in oklab, var(--red) 12%, transparent)", color: "var(--red)" }}>
      {children}
    </div>
  );
}
