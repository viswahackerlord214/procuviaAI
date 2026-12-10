import { NextResponse, type NextRequest } from "next/server";
import { getOrgContext } from "@/lib/auth/context";

/**
 * Securely streams a SitePulse photograph from private Supabase Storage
 * after verifying the user's project-level RLS access to the photo row.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const { data: photo } = await ctx.supabase
    .from("site_photos")
    .select("storage_path, mime_type, file_name")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();

  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: blob, error } = await ctx.supabase.storage.from("site-photos").download(photo.storage_path);
  if (error || !blob) return NextResponse.json({ error: "Storage read failed" }, { status: 500 });

  const arrayBuffer = await blob.arrayBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    headers: {
      "Content-Type": photo.mime_type || "image/jpeg",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
