import { uid } from "../../domain/ids";
import type { MeetingsSlice, SliceCreator } from "../types";
import type { Meeting } from "../../types";
import { assertTextLimit } from "../../inputLimits";
import { meetingTextBecomesPlaintext } from "../../meetings";

function validateMeetingText(patch: Partial<Meeting>, previous?: Meeting) {
  assertTextLimit("meetingTitle", patch.title, previous?.title);
  assertTextLimit("meetingDescription", patch.description, previous?.description);
  assertTextLimit("meetingLink", patch.link, previous?.link);
}

export const createMeetingsSlice: SliceCreator<MeetingsSlice> = (set) => ({
  addMeeting: (m) => set((s) => {
    validateMeetingText(m);
    return { meetings: [...s.meetings, { ...m, id: uid() }] };
  }),
  updateMeeting: (id, patch) => set((s) => ({ meetings: s.meetings.map((m) => {
    if (m.id !== id) return m;
    const next = { ...m, ...patch };
    if (meetingTextBecomesPlaintext(m.projectId, next.projectId, s.projects)) validateMeetingText(next);
    else validateMeetingText(patch, m);
    return next;
  }) })),
});
