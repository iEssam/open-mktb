import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { isPhotoKey } from "@/lib/domain/profiles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);

const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * A profile photo, read with the viewer's own session: Storage's row-level security on the avatars bucket
 * allows it only to people who share a workspace with the owner (the profile directory's rule). The key is the
 * SHA-256 of the bytes, so a URL never changes meaning and the browser may keep it for a year — privately.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = req.nextUrl.searchParams.get("v");
  if (!UUID.test(id) || !isPhotoKey(key)) return notFound();
  const { data, error } = await (await supabaseServer()).storage.from("avatars").download(`${id}/${key}`);
  if (error || !data || !TYPES.has(data.type)) return notFound();
  return new NextResponse(data, {
    headers: {
      "Content-Type": data.type,
      "Content-Length": String(data.size),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
