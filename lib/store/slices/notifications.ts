import { now, uid } from "../../domain/ids";
import { canSendNudge } from "../../domain/nudges";
import { assertTextLimit } from "../../inputLimits";
import { log } from "../helpers";
import type { NotificationsSlice, SliceCreator } from "../types";

export const createNotificationsSlice: SliceCreator<NotificationsSlice> = (set, get) => ({
  canNudge: (taskId, toId) => canSendNudge(get().nudges, get().currentUserId, taskId, toId),

  sendNudge: (taskId, toId, message, format) => {
    if (!get().canNudge(taskId, toId)) return false;
    if (format !== "preset") assertTextLimit("nudgeMessage", message);
    set((s) => ({
      nudges: [...s.nudges, { id: uid(), taskId, fromId: s.currentUserId ?? "", toId, message, ...(format ? {messageFormat: format} : {}), reply: null, at: now(), read: false }],
      activity: log(s, taskId, "nudge", { toId }),
    }));
    return true;
  },

  replyNudge: (nudgeId, reply, format) =>
    set((s) => {
      const n = s.nudges.find((x) => x.id === nudgeId);
      if (!n) return {};
      return {
        nudges: s.nudges.map((x) => (x.id === nudgeId ? { ...x, reply, replyFormat: format, read: true } : x)),
        activity: log(s, n.taskId, format === "preset" ? "nudge-preset-reply" : "nudge-reply", { reply, toId: n.fromId }),
      };
    }),

  markNudgesRead: () => set((s) => ({ nudges: s.nudges.map((n) => (n.toId === s.currentUserId ? { ...n, read: true } : n)) })),
});
