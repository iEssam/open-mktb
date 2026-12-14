// The browser uses the public gateway. Server requests stay on the Compose network.
// Both clients must use the same cookie name even when their hostnames differ.
export const sessionOptions = process.env.NEXT_PUBLIC_SELF_HOSTED === "1"
  ? { cookieOptions: { name: "sb-mktb-auth-token" } }
  : {};

export function backendUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  return process.env.NEXT_PUBLIC_SELF_HOSTED === "1" ? process.env.SUPABASE_INTERNAL_URL || url : url;
}
