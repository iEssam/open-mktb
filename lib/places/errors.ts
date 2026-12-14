import { codeOf, reasonOf } from "../errors";

const errorKeys = {
  "place-exists": "placeExists",
  "invalid-name": "placeInvalid",
  forbidden: "placeForbidden",
  "too-many-places": "placeLimit",
  "place-not-found": "placeMissing",
} as const;

export type PlaceErrorKey = typeof errorKeys[keyof typeof errorKeys] | "placeError";

export class PlaceError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PlaceError";
  }
}

export function placeErrorKey(error: unknown): PlaceErrorKey {
  const code = error instanceof PlaceError ? error.code : "";
  return Object.hasOwn(errorKeys, code) ? errorKeys[code as keyof typeof errorKeys] : "placeError";
}

export function placeFailure(error: unknown): { error: string; status: number } {
  const code = codeOf(error);
  if (code === "23505") return { error: "place-exists", status: 409 };
  if (reasonOf(error) === "place_limit") return { error: "too-many-places", status: 400 };
  if (reasonOf(error) === "invalid_place_name") return { error: "invalid-name", status: 400 };
  if (code === "42501") return { error: "forbidden", status: 403 };
  if (code === "P0002") return { error: "place-not-found", status: 404 };
  return { error: "places-unavailable", status: 503 };
}
