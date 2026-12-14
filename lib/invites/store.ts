"use client";
import { finishJoin, listInvitations, type Invitation } from "@/lib/crypto/inviteFlow";
import { useUI } from "@/lib/ui";
import { createInvitesStore } from "./createStore";
import { singleFlight } from "./view";
import { inviteFailure } from "../crypto/inviteErrors";

export const useInvites = createInvitesStore(listInvitations);

export { isOpen } from "./view";

export function useProjectInvitation(projectId: string, userId: string | null | undefined): Invitation | undefined {
  return useInvites((s) => {
    let latest: Invitation | undefined;
    for (const i of s.items) if (i.invitee_id === userId && i.project_id === projectId && (!latest || latest.created_at < i.created_at)) latest = i;
    return latest;
  });
}

const once = singleFlight<"opened" | "waiting">();

export function finishJoinOnce(userId: string, inv: Invitation, openedMessage: string): Promise<"opened" | "waiting"> {
  return once(inv.id, async () => {
    const invites = useInvites.getState();
    try {
      const result = await finishJoin(userId, inv);
      invites.note(inv.id, null);
      if (result === "opened") { useUI.getState().say(openedMessage); await invites.refresh(); }
      return result;
    } catch (error) {
      invites.note(inv.id, inviteFailure(error));
      return "waiting";
    }
  });
}
