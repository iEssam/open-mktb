"use client";

import { BrandBars } from "@/components/ui/BrandBars";
import { useState } from "react";
import { useFormStatus } from "react-dom";

export function ConsentButtons({ approve, deny, working }: { approve: string; deny: string; working: string }) {
  const { pending } = useFormStatus();
  const [choice, setChoice] = useState<"approve" | "deny" | null>(null);
  const busy = (value: "approve" | "deny") => pending && choice === value;
  return (
    <div className="mt-6 flex gap-2.5" aria-busy={pending}>
      <button
        name="decision"
        value="approve"
        disabled={pending}
        onClick={() => setChoice("approve")}
        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-12 bg-text px-5 text-15 font-medium text-bg transition hover:brightness-110 disabled:cursor-progress disabled:opacity-80 disabled:hover:brightness-100"
      >
        {busy("approve") && <BrandBars loading height={16} width={2.5} gap={2} />}
        {busy("approve") ? working : approve}
      </button>
      <button
        name="decision"
        value="deny"
        disabled={pending}
        onClick={() => setChoice("deny")}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-12 bg-surface-2 px-5 text-15 font-medium transition hover:bg-surface-3 disabled:cursor-progress disabled:opacity-60 disabled:hover:bg-surface-2"
      >
        {busy("deny") && <BrandBars loading height={16} width={2.5} gap={2} />}
        {deny}
      </button>
      <span role="status" className="sr-only">{pending ? working : ""}</span>
    </div>
  );
}
