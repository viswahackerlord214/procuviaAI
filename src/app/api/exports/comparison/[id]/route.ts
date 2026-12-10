import { NextResponse, type NextRequest } from "next/server";
import { getOrgContext } from "@/lib/auth/context";
import { generateComparisonExcel, generateComparisonPdf } from "@/lib/services/exports";
import type { ComparisonSession, Quotation, QuotationItem } from "@/lib/types";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const format = req.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";

  const { data: session } = await ctx.supabase
    .from("comparison_sessions")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });

  const [{ data: quoteRows }, { data: latestResult }] = await Promise.all([
    ctx.supabase.from("quotations").select("*, items:quotation_items(*), supplier:suppliers(name)").eq("session_id", id),
    ctx.supabase.from("comparison_results").select("summary").eq("session_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const quotations = ((quoteRows ?? []) as unknown as (Quotation & { items: QuotationItem[]; supplier?: { name: string } | null })[]).map(
    (q) => ({ ...q, supplier_name: q.supplier?.name || q.supplier_name_raw || "Unknown" }),
  );

  const safeTitle = session.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);

  if (format === "xlsx") {
    const buf = await generateComparisonExcel({ org: ctx.org, session: session as ComparisonSession, quotations });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="comparison-${safeTitle}.xlsx"`,
      },
    });
  }

  const bytes = await generateComparisonPdf({
    org: ctx.org,
    session: session as ComparisonSession,
    quotations,
    summary: latestResult?.summary ?? null,
  });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="comparison-${safeTitle}.pdf"`,
    },
  });
}
