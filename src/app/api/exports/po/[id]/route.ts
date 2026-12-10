import { NextResponse, type NextRequest } from "next/server";
import { getOrgContext } from "@/lib/auth/context";
import { generatePurchaseOrderPdf } from "@/lib/services/exports";
import type { PurchaseOrder, PurchaseOrderItem, Supplier } from "@/lib/types";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const { data: po } = await ctx.supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!po) return NextResponse.json({ error: "Purchase order not found" }, { status: 404 });

  const [{ data: items }, { data: supplier }] = await Promise.all([
    ctx.supabase.from("purchase_order_items").select("*").eq("purchase_order_id", id).order("line_no"),
    ctx.supabase.from("suppliers").select("*").eq("id", po.supplier_id).maybeSingle(),
  ]);

  const bytes = await generatePurchaseOrderPdf({
    org: ctx.org,
    po: po as PurchaseOrder,
    supplier: (supplier as Supplier) ?? null,
    items: (items ?? []) as PurchaseOrderItem[],
  });

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${po.po_number}.pdf"`,
    },
  });
}
