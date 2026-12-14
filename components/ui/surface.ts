/**
 * Shared surfaces for cards, menus and popovers. Add layout and
 * padding next to them, e.g. cx(SURFACE.card, "p-4"). Card (components/ui) is SURFACE.card with p-5.
 */
export const SURFACE = {
  /** Cards on a page. */
  card: "rounded-20 border-[0.5px] border-line-strong bg-surface",
  /** Dropdown menus: account, workspace, row and project menus, the listbox. */
  menu: "rounded-14 border-[0.5px] border-line-strong bg-surface-overlay p-1 shadow-floating",
  /** Popovers: date pickers, the account menu panel. */
  popover: "rounded-16 border-[0.5px] border-line-strong bg-surface-overlay shadow-floating",
} as const;
