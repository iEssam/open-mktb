import limits from "./input-limits.json";

export const INPUT_LIMITS = Object.freeze(limits);
export type TextLimit = Exclude<keyof typeof limits, "bulkBytes" | "bulkTasks" | "jiraBytes" | "jiraRows">;

export function exceedsTextLimit(field: TextLimit, value: string | null | undefined, previous?: string | null) {
  return value != null && value !== previous && value.length > INPUT_LIMITS[field];
}

export class InputLimitError extends RangeError {
  constructor(readonly field: TextLimit) {
    super(`${field} must be at most ${INPUT_LIMITS[field]} characters`);
  }
}

export function assertTextLimit(field: TextLimit, value: string | null | undefined, previous?: string | null) {
  if (exceedsTextLimit(field, value, previous)) throw new InputLimitError(field);
}

export type BatchLimit = "bulkBytes" | "bulkTasks" | "jiraBytes" | "jiraRows";
export class ImportLimitError extends RangeError {
  constructor(readonly limit: BatchLimit) {
    super(`${limit} exceeds ${INPUT_LIMITS[limit]}`);
  }
}

export function assertByteLimit(field: "bulkBytes" | "jiraBytes", text: string) {
  const max = INPUT_LIMITS[field];
  if (text.length > max || new TextEncoder().encode(text).length > max) throw new ImportLimitError(field);
}
