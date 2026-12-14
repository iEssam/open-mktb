"use client";

import { Button } from "@/components/ui";
import { useTranslations } from "next-intl";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  const t = useTranslations("routeStates");
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="display text-2xl">{t("workspaceError")}</h1>
      <p role="alert" className="mt-3 leading-7 text-muted">{t("workspaceErrorHelp")}</p>
      <Button onClick={reset} className="mt-5">{t("retry")}</Button>
    </main>
  );
}
