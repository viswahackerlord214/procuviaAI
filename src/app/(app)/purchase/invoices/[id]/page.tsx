import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/auth/context";
import type { Invoice, InvoiceDiscrepancy, InvoiceItem, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/lib/types";
import { InvoiceDetailClient } from "./invoice-detail-client";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgPage();
  const { id } = await params;

  const { data: invoice } = await ctx.supabase
    .from("invoices")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!invoice) notFound();

  const [{ data: items }, { data: discrepancies }, { data: supplier }, { data: po }, { data: poItems }] = await Promise.all([
    ctx.supabase.from("invoice_items").select("*").eq("invoice_id", id).order("line_no"),
    ctx.supabase.from("invoice_discrepancies").select("*").eq("invoice_id", id).order("created_at"),
    invoice.supplier_id ? ctx.supabase.from("suppliers").select("*").eq("id", invoice.supplier_id).maybeSingle() : Promise.resolve({ data: null }),
    invoice.purchase_order_id ? ctx.supabase.from("purchase_orders").select("*").eq("id", invoice.purchase_order_id).maybeSingle() : Promise.resolve({ data: null }),
    invoice.purchase_order_id ? ctx.supabase.from("purchase_order_items").select("*").eq("purchase_order_id", invoice.purchase_order_id) : Promise.resolve({ data: [] }),
  ]);

  return (
    <InvoiceDetailClient
      invoice={invoice as Invoice}
      items={(items ?? []) as InvoiceItem[]}
      discrepancies={(discrepancies ?? []) as InvoiceDiscrepancy[]}
      supplier={(supplier as Supplier) ?? null}
      po={(po as PurchaseOrder) ?? null}
      poItems={(poItems ?? []) as PurchaseOrderItem[]}
      currency={ctx.org.currency}
      canWrite={ctx.canWrite}
    />
  );
}
