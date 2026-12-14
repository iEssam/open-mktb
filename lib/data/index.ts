import { DEMO_MODE } from "../mode";
import { localRepository } from "./local";
import type { OfficeRepository } from "./repository";
import { supabaseRepository } from "./supabase";

export const repository: OfficeRepository = DEMO_MODE ? localRepository : supabaseRepository;

export { devicePreferences } from "./local";
export { DATA_KEYS, PREF_KEYS } from "./repository";
export type { OfficeRepository, OfficeSnapshot } from "./repository";
