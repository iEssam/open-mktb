"use client";

import { motion } from "motion/react";
import type { ComponentProps } from "react";
import { cx } from "@/components/ui";

/** How dark the backdrop is. Each value is a copy that existed before the component; keep them exact. */
const TONE = {
  35: "bg-black/35", // Command menu.
  40: "bg-black/40", // Task sheet.
  50: "bg-black/50", // Dialogs and sheets. The default.
  55: "bg-black/55", // Bury-project confirmation, Jira drop target.
} as const;

const BLUR = {
  sm: "backdrop-blur-sm", // The default.
  "2px": "backdrop-blur-[2px]", // Task sheet.
  "3px": "backdrop-blur-[3px]", // Command menu.
} as const;

const LAYER = {
  dialog: "z-dialog", // The default.
  sheet: "z-sheet",
  float: "z-float",
  command: "z-command",
} as const;

export type OverlayProps = ComponentProps<typeof motion.div> & {
  tone?: keyof typeof TONE;
  blur?: keyof typeof BLUR;
  layer?: keyof typeof LAYER;
};

/**
 * The dimmed, blurred full-screen backdrop behind dialogs, sheets and the command menu. It fades
 * in and out; pass initial/animate/exit to change that. Put layout classes for the content
 * (flex, padding, alignment) in className.
 */
export function Overlay({ tone = 50, blur = "sm", layer = "dialog", className, initial = { opacity: 0 }, animate = { opacity: 1 }, exit = { opacity: 0 }, ...rest }: OverlayProps) {
  return <motion.div className={cx("fixed inset-0", LAYER[layer], TONE[tone], BLUR[blur], className)} initial={initial} animate={animate} exit={exit} {...rest} />;
}
