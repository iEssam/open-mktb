import type { ComponentProps } from "react";
import { cx } from "@/components/ui";

/**
 * Menu row styles. Each variant reproduces one menu that existed before the component, so the
 * menus keep their exact look; pick the one for the menu you are in, and put state classes
 * (selected, danger) in className. New menus should use "context".
 */
export const MENU_ITEM = {
  /** Right-click and row menus (ContextMenu). */
  context: "flex w-full items-center gap-2.5 rounded-legacy-9 px-3 py-1.5 text-start text-legacy-0.85 transition disabled:pointer-events-none disabled:opacity-40",
  /** A workspace in the workspace switcher. */
  workspace: "flex w-full items-center gap-2.5 rounded-10 px-3 py-2 text-legacy-0.8438 transition hover:bg-surface-overlay-hover",
  /** A muted link row: the switcher's manage link, the project menu. */
  link: "flex w-full items-center gap-2.5 rounded-10 px-3 py-2 text-legacy-0.8438 text-muted hover:bg-surface-overlay-hover hover:text-text",
  /** The account menu in the sidebar. */
  account: "flex h-9 w-full items-center gap-2.5 rounded-10 px-3 text-legacy-0.8438 transition",
  /** Account actions in the admin list. */
  admin: "flex h-9 w-full items-center gap-2.5 rounded-10 px-3 text-13 transition disabled:opacity-50",
  /** Options in a prep popover. */
  option: "flex w-full items-center gap-2 rounded-10 px-2.5 py-2 text-start text-13 transition hover:bg-surface-overlay-hover",
  /** Quick actions on a task. */
  row: "flex w-full items-center gap-2 rounded-10 px-2 py-1.5 text-start text-13 transition",
  /** The status picker on a task row. */
  status: "flex w-full items-center gap-2.5 rounded-10 px-3 py-1.5 text-legacy-0.8438 hover:bg-surface-overlay-hover",
} as const;

/** Colour classes shared by several menus. */
export const MENU_TONE = {
  muted: "text-muted hover:bg-surface-overlay-hover hover:text-text",
  danger: "text-red hover:bg-red/10",
} as const;

/** A menu row button. Every other prop goes to the button as given. */
export function MenuItem({ variant, className, ...rest }: ComponentProps<"button"> & { variant: keyof typeof MENU_ITEM }) {
  return <button className={cx(MENU_ITEM[variant], className)} {...rest} />;
}
