import { createHash, timingSafeEqual } from "node:crypto";
export const randomToken = (prefix = "") => prefix + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
export const sha256 = (text: string): Buffer => createHash("sha256").update(text).digest();
export function secretMatches(secret: string, hash: Uint8Array): boolean {
  const actual = sha256(secret);
  return actual.length === hash.length && timingSafeEqual(actual, hash);
}
