import { backendUrl, sessionOptions } from "./endpoint";
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient<Database>(backendUrl(), process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    ...sessionOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
        }
      },
    },
  });
}
