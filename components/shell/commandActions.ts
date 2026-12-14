import type { LucideIcon } from "lucide-react";
import { Copy, ExternalLink, Hand, Link2, SquareArrowOutUpRight } from "lucide-react";
import type { SearchEntry } from "@/lib/search";
import type { TaskStatus } from "@/lib/types";

export interface CommandAction {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The task's current status, shown as a dot instead of an icon. */
  status?: TaskStatus;
  run: () => void;
}

export interface ActionContext {
  entry: SearchEntry;
  /** Strings, already translated. */
  text: {
    open: string;
    newTab: string;
    copyLink: string;
    copyKey: string;
    take: string;
    setStatus: (status: TaskStatus) => string;
  };
  currentStatus?: TaskStatus;
  canTake: boolean;
  statuses: readonly TaskStatus[];
  open: () => void;
  openNewTab: () => void;
  copy: (text: string, saidKey: "link" | "key") => void;
  link: string;
  setStatus: (status: TaskStatus) => void;
  take: () => void;
}

/** What can be done with one result besides opening it. Tasks get status changes; everything gets a link. */
export function actionsFor(ctx: ActionContext): CommandAction[] {
  const { entry, text } = ctx;
  const list: CommandAction[] = [
    { id: "open", label: text.open, icon: ExternalLink, run: ctx.open },
    { id: "new-tab", label: text.newTab, icon: SquareArrowOutUpRight, run: ctx.openNewTab },
  ];
  if (entry.kind === "task") {
    for (const status of ctx.statuses) {
      if (status === ctx.currentStatus) continue;
      list.push({ id: `status-${status}`, label: text.setStatus(status), icon: Hand, status, run: () => ctx.setStatus(status) });
    }
    if (ctx.canTake) list.push({ id: "take", label: text.take, icon: Hand, run: ctx.take });
    if (entry.key) list.push({ id: "copy-key", label: text.copyKey, icon: Copy, run: () => ctx.copy(entry.key!, "key") });
  }
  list.push({ id: "copy-link", label: text.copyLink, icon: Link2, run: () => ctx.copy(ctx.link, "link") });
  return list;
}
