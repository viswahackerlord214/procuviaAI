import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/auth/context";
import type { GoodsReceipt, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/lib/types";
import { PODetailClient } from "./po-detail-client";

export default async function PurchaseOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgPage();
  const { id } = await params;

  const { data: po } = await ctx.supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!po) notFound();

  const [{ data: items }, { data: supplier }, { data: grns }, { data: invoices }] = await Promise.all([
    ctx.supabase.from("purchase_order_items").select("*").eq("purchase_order_id", id).order("line_no"),
    ctx.supabase.from("suppliers").select("*").eq("id", po.supplier_id).maybeSingle(),
    ctx.supabase.from("goods_receipts").select("*").eq("purchase_order_id", id).order("receipt_date", { ascending: false }),
    ctx.supabase.from("invoices").select("id, invoice_number, status, match_status, total_amount, disputed_amount").eq("purchase_order_id", id),
  ]);

  return (
    <PODetailClient
      po={po as PurchaseOrder}
      items={(items ?? []) as PurchaseOrderItem[]}
      supplier={(supplier as Supplier) ?? null}
      grns={(grns ?? []) as GoodsReceipt[]}
      invoices={invoices ?? []}
      currency={ctx.org.currency}
      canWrite={ctx.canWrite}
    />
  );
}
