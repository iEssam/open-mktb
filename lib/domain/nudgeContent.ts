export const NUDGE_PRESETS = ["status", "help", "beforeMeeting"] as const;
export const NUDGE_REPLIES = ["working", "needHelp", "done"] as const;
export type NudgePreset = (typeof NUDGE_PRESETS)[number];
export type NudgeReply = (typeof NUDGE_REPLIES)[number];
export type NudgeContent<K extends string> = {kind:"text"; value:string} | {kind:"preset"; key:K};

export function readNudgeContent<K extends string>(value: string, format: unknown, allowed: readonly K[]): NudgeContent<K> {
  if (format === undefined || format === null || format === "text") return {kind:"text", value};
  if (format === "preset" && (allowed as readonly string[]).includes(value)) return {kind:"preset", key:value as K};
  throw new Error("Invalid nudge content format");
}

export function renderNudgeContent<K extends string>(content: NudgeContent<K>, translate: (key:K)=>string): string {
  return content.kind === "preset" ? translate(content.key) : content.value;
}
