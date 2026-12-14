import type { ComponentProps } from "react";
import { cx } from "@/components/ui";

const TONE = { danger: "bg-banner-danger", warning: "bg-banner-warning" } as const;
const PLACEMENT = {
  /** Pinned over the top of the page, above everything. */
  top: "fixed inset-x-0 top-0 z-banner flex items-center justify-center gap-3 px-4 py-1.5 text-center text-px-13 text-white",
  /** In the page flow; wraps on narrow screens. */
  inline: "flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-center text-sm text-white",
} as const;

/** A full-width notice strip (sync failures, overlapping edits). Pass role="alert" or role="status". */
export function Banner({ tone, placement, className, ...rest }: ComponentProps<"div"> & { tone: keyof typeof TONE; placement: keyof typeof PLACEMENT }) {
  return <div className={cx(PLACEMENT[placement], TONE[tone], className)} {...rest} />;
}
