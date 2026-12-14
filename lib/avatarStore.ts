"use client";

import { supabaseBrowser } from "./supabase/client";

const BUCKET = "avatars";

export class AvatarUploadError extends Error {
  constructor(readonly cause: unknown) { super("avatar upload failed"); this.name = "AvatarUploadError"; }
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Store the caller's photo as `<userId>/<sha-256>` in the private avatars bucket and return the key.
 * Same bytes, same key: re-uploading is idempotent. Older files are removed, except `keep` (the key the
 * saved profile may still point at until the new one is saved).
 */
export async function uploadAvatar(userId: string, image: Blob, keep?: string | null): Promise<string> {
  const key = await sha256Hex(image);
  const bucket = supabaseBrowser().storage.from(BUCKET);
  const { error } = await bucket.upload(`${userId}/${key}`, image, { contentType: image.type || "image/webp", upsert: true, cacheControl: "31536000" });
  if (error) throw new AvatarUploadError(error);
  void bucket.list(userId, { limit: 100 }).then(({ data }) => {
    const stale = (data ?? []).map((f) => f.name).filter((name) => name !== key && name !== keep);
    if (stale.length) return bucket.remove(stale.map((name) => `${userId}/${name}`));
  }).catch(() => undefined);
  return key;
}

/** A data: URL as a Blob, decoded by hand: the CSP's connect-src blocks fetch() on data: URLs. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ""] = dataUrl.split(",");
  const type = /^data:([^;,]+)/.exec(head)?.[1] ?? "image/webp";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
