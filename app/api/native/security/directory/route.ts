import { backendUrl } from "@/lib/supabase/endpoint";
import { createClient } from "@supabase/supabase-js";
import { commitDirectoryRequest } from "@/lib/security/directoryCommit";
import { json } from "@/lib/supabase/guard";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json({error:"invalid-request"},415);
  const authorization = req.headers.get("authorization");
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return json({error:"unauthenticated"},401);
  const url=backendUrl(), key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return json({error:"not-configured"},503);
  const client = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:authorization}}});
  const {data,error}=await client.auth.getUser(authorization.slice(7));
  if(error || !data.user) return json({error:"unauthenticated"},401);
  const {data:profile}=await client.from("profiles").select("active,onboarded").eq("id",data.user.id).maybeSingle();
  if(!profile?.active || !profile.onboarded) return json({error:"forbidden"},403);
  return commitDirectoryRequest(req,data.user.id);
}
