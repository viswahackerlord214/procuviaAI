import { requireOrgPage } from "@/lib/auth/context";
import type { GoodsReceipt, Invoice, PurchaseOrder, Supplier } from "@/lib/types";
import { PurchaseHub } from "./purchase-hub";

export default async function PurchasePage() {
  const ctx = await requireOrgPage();

  const [{ data: pos }, { data: grns }, { data: invoices }, { data: suppliers }, { data: projects }] = await Promise.all([
    ctx.supabase
      .from("purchase_orders")
      .select("*, supplier:suppliers(name), items:purchase_order_items(*)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("goods_receipts")
      .select("*, po:purchase_orders(po_number), supplier:suppliers(name)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("invoices")
      .select("*, po:purchase_orders(po_number), supplier:suppliers(name)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase.from("suppliers").select("id, name").eq("organization_id", ctx.org.id).order("name"),
    ctx.supabase.from("projects").select("id, name").eq("organization_id", ctx.org.id).order("name"),
  ]);

  return (
    <PurchaseHub
      purchaseOrders={(pos ?? []) as unknown as (PurchaseOrder & { supplier?: { name: string } | null; items: { id: string; product_name: string; quantity: number; unit: string; unit_price: number; tax_pct: number }[] })[]}
      goodsReceipts={(grns ?? []) as unknown as (GoodsReceipt & { po?: { po_number: string } | null; supplier?: { name: string } | null })[]}
      invoices={(invoices ?? []) as unknown as (Invoice & { po?: { po_number: string } | null; supplier?: { name: string } | null })[]}
      suppliers={(suppliers ?? []) as Pick<Supplier, "id" | "name">[]}
      projects={(projects ?? []) as { id: string; name: string }[]}
      currency={ctx.org.currency}
      canWrite={ctx.canWrite}
    />
  );
}
