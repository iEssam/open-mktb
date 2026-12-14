"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { workspaceScope } from "./workspaceScope";
import { supabaseBrowser } from "../supabase/client";
import type { Database } from "../supabase/database.types";
import type { Member } from "../types";
import { scheduleError } from "../presence";
import { assertTextLimit } from "../inputLimits";
import { codedError } from "../errors";
import { storedAvatar } from "../domain/profiles";

type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];

export async function saveOwnProfile(patch: Partial<Omit<Member, "id">>) {
  assertTextLimit("profileName", patch.name);
  assertTextLimit("profileTitle", patch.title);
  assertTextLimit("profileBio", patch.bio);
  const update: ProfileUpdate = {};
  if (patch.name !== undefined) update.full_name = patch.name;
  if (patch.bio !== undefined) update.bio = patch.bio;
  if (patch.cover !== undefined) update.cover = patch.cover;
  if (patch.avatar !== undefined) update.avatar = storedAvatar(patch.avatar) as unknown as ProfileUpdate["avatar"];
  const work: Record<string, unknown> = {};
  if (patch.title !== undefined) work.title = patch.title;
  if (patch.capacity !== undefined) work.capacity = patch.capacity;
  if (patch.workStatus !== undefined) work.work_status = patch.workStatus;
  if (patch.schedule !== undefined) {
    if (patch.schedule && scheduleError(patch.schedule)) throw new Error("Invalid work schedule");
    work.work_schedule = patch.schedule;
  }
  if (patch.override !== undefined) {
    work.status_override = patch.override?.status ?? null;
    work.status_override_until = patch.override?.until ?? null;
  }
  if (Object.keys(work).length) {
    const scope = workspaceScope();
    const {data: rows, error} = await (supabaseBrowser() as unknown as SupabaseClient).from("workspace_members").update(work).eq("workspace_id", scope.workspaceId).eq("user_id", scope.userId).select("user_id");
    if (error || !rows?.length) throw new Error("Unable to save workspace profile");
  }
  if (!Object.keys(update).length) return;

  const supabase = supabaseBrowser();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("No session");
  const { data: rows, error } = await supabase.from("profiles").update(update).eq("id", data.user.id).select("id");
  if (error) throw codedError(error);
  if (!rows?.length) throw new Error("Profile not updated");
}
