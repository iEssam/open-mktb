"use client";

import type { ClipboardEvent } from "react";
import { useTranslations } from "next-intl";
import { exceedsTextLimit, INPUT_LIMITS, type TextLimit } from "@/lib/inputLimits";
import { useUI } from "@/lib/ui";

export function useTextLimit(notify: (message: string) => void = (message) => useUI.getState().say(message)) {
  const t = useTranslations("inputLimits");
  const report = (field: TextLimit) => notify(t("tooLong", { field: t(`fields.${field}`), max: INPUT_LIMITS[field] }));
  const reject = (field: TextLimit, value: string, previous?: string | null) => {
    if (!exceedsTextLimit(field, value, previous)) return false;
    report(field);
    return true;
  };
  const bind = <T extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement | HTMLTextAreaElement>(field: TextLimit) => ({
    maxLength: INPUT_LIMITS[field],
    onPaste(event: ClipboardEvent<T>) {
      const { value, selectionStart, selectionEnd } = event.currentTarget;
      const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
      const incoming = event.currentTarget instanceof HTMLInputElement ? pasted.replace(/\n/g, "") : pasted;
      const next = value.slice(0, selectionStart ?? value.length) + incoming + value.slice(selectionEnd ?? value.length);
      if (incoming && reject(field, next)) event.preventDefault();
    },
  });
  return { bind, reject, report };
}
