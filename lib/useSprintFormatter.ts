"use client";

import { useTranslations } from "next-intl";
import { sprintLabel, sprintName } from "./sprintFormatting";

export function useSprintFormatter() {
  const t = useTranslations("sprintFormatting");
  const translate = (number: string) => t("number", { number });
  return {
    sprintName: (number: number) => sprintName(number, translate),
    sprintLabel: (sprint: { number: number; name?: string | null }) => sprintLabel(sprint, translate),
  };
}
