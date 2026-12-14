"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { englishEnabled, isEnabledLocale, localeCookie } from "./config";

export async function setLocale(value: string): Promise<void> {
  if (!isEnabledLocale(value, englishEnabled())) {
    throw new Error("Unsupported locale");
  }
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const client = await supabaseServer();
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") throw authError;
    if (user) {
      const { data, error } = await client.from("profiles").update({ locale: value }).eq("id", user.id).select("id");
      if (error || !data?.length) throw new Error("Unable to save locale preference");
    }
  }
  (await cookies()).set(localeCookie, value, { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}
