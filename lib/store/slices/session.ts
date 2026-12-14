import { resetKeys, useIdentityAlerts } from "../../crypto/runtime";
import { initialData } from "../../data/demo";
import { emptyState } from "../../data/empty";
import { unbindSupabaseWorkspace } from "../../data/supabase";
import { useSyncStatus } from "../../data/supabase/status";
import { DEFAULT_THEME } from "../../design/theme";
import { now } from "../../domain/ids";
import { DEMO_MODE } from "../../mode";
import type { SessionSlice, SliceCreator } from "../types";

export const createSessionSlice: SliceCreator<SessionSlice> = (set) => ({
  currentUserId: null,
  sinceForCurrent: null,
  theme: DEFAULT_THEME,
  isAdmin: false,

  signIn: (id) =>
    set((s) => ({
      currentUserId: id,
      sinceForCurrent: s.lastSeen[id] ?? null,
      lastSeen: { ...s.lastSeen, [id]: now() },
    })),

  attachAccount: (id, members, isAdmin) =>
    set((s) => ({
      currentUserId: id,
      members,
      isAdmin,
      sinceForCurrent: s.lastSeen[id] ?? null,
      lastSeen: { ...s.lastSeen, [id]: now() },
    })),

  signOut: () => {
    if (!DEMO_MODE) {
      unbindSupabaseWorkspace();
      resetKeys();
      useIdentityAlerts.setState({ userIds: [] });
      useSyncStatus.setState({ error: null, hidden: [], dismissed: [] });
      set({ ...emptyState(), currentUserId: null, sinceForCurrent: null, isAdmin: false, poker: null });
      return;
    }
    set({ currentUserId: null, sinceForCurrent: null, isAdmin: false, poker: null });
  },

  setTheme: (theme) => set({ theme }),

  resetDemo: () => set({ ...initialData(typeof document === "undefined" ? "ar" : document.documentElement.lang), currentUserId: null, sinceForCurrent: null, isAdmin: false, poker: null }),
});
