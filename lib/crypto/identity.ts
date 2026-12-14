import { ed25519 } from "@noble/curves/ed25519.js";
import { fromB64u, toB64u, utf8 } from "./bytes";

export const identityPublicKey = (seed: Uint8Array): string => toB64u(ed25519.getPublicKey(seed));

export const signText = (seed: Uint8Array, text: string): string => toB64u(ed25519.sign(utf8(text), seed));
export function verifyText(identityPub: string, text: string, signature: string | null | undefined): boolean {
  if (!signature) return false;
  try {
    return ed25519.verify(fromB64u(signature), utf8(text), fromB64u(identityPub));
  } catch {
    return false;
  }
}

export const recoveryMessage = (userId: string, recoveryPublicKey: string) => `office-recovery|${userId}|${recoveryPublicKey}`;

export const rootTransitionMessage = (userId: string, oldRoot: string, newRoot: string) => `office-root-transition|${userId}|${oldRoot}|${newRoot}`;

const deviceMessage = (userId: string, deviceId: string, devicePublicKey: string) => utf8(`office-device|${userId}|${deviceId}|${devicePublicKey}`);

export const signDevice = (seed: Uint8Array, userId: string, deviceId: string, devicePublicKey: string): string => toB64u(ed25519.sign(deviceMessage(userId, deviceId, devicePublicKey), seed));

export function verifyDevice(identityPub: string, userId: string, deviceId: string, devicePublicKey: string, signature: string | null): boolean {
  if (!signature) return false;
  try {
    return ed25519.verify(fromB64u(signature), deviceMessage(userId, deviceId, devicePublicKey), fromB64u(identityPub));
  } catch {
    return false;
  }
}

export async function fingerprint(publicKey: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", fromB64u(publicKey)));
  const hex = Array.from(digest.slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
  return (hex.match(/.{4}/g) ?? []).join(" ").toUpperCase();
}
