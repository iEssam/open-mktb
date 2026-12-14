import { create } from "zustand";
import type { Invitation } from "../crypto/inviteState";
import type { InviteFailure } from "../crypto/inviteErrors";

export interface InvitesState {
  items: Invitation[];
  loaded: boolean;
  error: string | null;
  joinNotes: Record<string, InviteFailure>;
  opened: Record<string, true>;
  refresh: () => Promise<void>;
  note: (id: string, failure: InviteFailure | null) => void;
  markOpened: (id: string) => void;
}

export function createInvitesStore(load: () => Promise<Invitation[]>) {
  return create<InvitesState>((set) => ({
    items: [], loaded: false, error: null, joinNotes: {}, opened: {},
    refresh: async () => {
      try { set({ items: await load(), loaded: true, error: null }); }
      catch (e) { set({ error: e instanceof Error ? e.message : "readInvitations" }); }
    },
    note: (id, text) => set((s) => {
      const joinNotes = { ...s.joinNotes };
      if (text) joinNotes[id] = text; else delete joinNotes[id];
      return { joinNotes };
    }),
    markOpened: (id) => set((s) => (s.opened[id] ? s : { opened: { ...s.opened, [id]: true } })),
  }));
}
