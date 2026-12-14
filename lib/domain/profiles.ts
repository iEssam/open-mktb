import type { ProfileRow } from "../supabase/database.types";
import { AVATAR_PATTERNS, type Avatar, type BrandColor, type Member, type WorkStatus } from "../types";

const colors: BrandColor[] = ["blue", "red", "yellow", "green", "ivory", "ink"];
const colorOf = (value: unknown): BrandColor => colors.includes(value as BrandColor) ? value as BrandColor : "blue";

export type AvatarSource = Pick<ProfileRow, "id" | "full_name" | "cover" | "avatar">;
export const AVATAR_COLUMNS = "id, full_name, cover, avatar";

const PHOTO_KEY = /^[0-9a-f]{64}$/;
export const isPhotoKey = (value: unknown): value is string => typeof value === "string" && PHOTO_KEY.test(value);
/** Same-origin URL of a stored photo; the route checks the viewer may see this profile. Immutable per key. */
export const avatarUrl = (userId: string, photoKey: string) => `/api/avatar/${userId}?v=${photoKey}`;

export function profileAvatar(profile: AvatarSource): Avatar {
  const avatar = profile.avatar && typeof profile.avatar === "object" && !Array.isArray(profile.avatar) ? profile.avatar : {};
  const photoKey = isPhotoKey(avatar.photoKey) ? avatar.photoKey : null;
  const inline = typeof avatar.photo === "string" && avatar.photo.startsWith("data:image/") ? avatar.photo : null;
  const photo = photoKey ? avatarUrl(profile.id, photoKey) : inline;
  return {
    kind: avatar.kind === "photo" && photo ? "photo" : "blob",
    pattern: AVATAR_PATTERNS.includes(avatar.pattern as Avatar["pattern"]) ? avatar.pattern as Avatar["pattern"] : "plain",
    color: colorOf(avatar.color ?? profile.cover),
    seed: typeof avatar.seed === "string" && avatar.seed ? avatar.seed : profile.id,
    photo,
    photoKey,
  };
}

/** What profiles.avatar stores: with a stored file, only its key (the URL is derived on read). */
export function storedAvatar(a: Avatar): Avatar {
  return isPhotoKey(a.photoKey) ? { ...a, photo: null } : { ...a, photoKey: null };
}

export type MemberSource = Pick<ProfileRow, "id" | "full_name" | "title" | "bio" | "cover" | "capacity" | "work_status" | "avatar">;

export function profileToMember(profile: MemberSource): Member {
  return {
    id: profile.id,
    name: profile.full_name,
    title: profile.title,
    bio: profile.bio,
    cover: colorOf(profile.cover),
    capacity: profile.capacity,
    workStatus: ["focus", "available", "meeting", "away"].includes(profile.work_status) ? profile.work_status as WorkStatus : "available",
    avatar: profileAvatar(profile),
  };
}
