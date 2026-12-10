"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit, notify } from "@/lib/services/audit";
import { calculateOrderTotals } from "@/lib/services/finance";
import { runThreeWayMatch } from "@/lib/services/reconciliation";
import type { Invoice, InvoiceItem, POStatus, PurchaseOrder, PurchaseOrderItem } from "@/lib/types";
import { todayISO } from "@/lib/utils";

const createPoSchema = z.object({
  supplier_id: z.string().uuid("Select a supplier"),
  order_date: z.string().default(() => todayISO()),
  expected_delivery_date: z.string().nullable().optional(),
  delivery_address: z.string().trim().max(400).nullable().optional(),
  payment_terms: z.string().trim().max(120).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  project: z.string().trim().max(80).nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
  delivery_charges: z.coerce.number().min(0).default(0),
  other_charges: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z
    .array(
      z.object({
        product_name: z.string().trim().min(1),
        description: z.string().trim().nullable().optional(),
        quantity: z.coerce.number().positive(),
        unit: z.string().trim().default("units"),
        unit_price: z.coerce.number().min(0),
        discount_pct: z.coerce.number().min(0).max(100).default(0),
        tax_pct: z.coerce.number().min(0).max(100).default(18),
      }),
    )
    .min(1, "Add at least one line item"),
});

export async function createPurchaseOrderAction(input: z.infer<typeof createPoSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(createPoSchema, input);
    const poNumber = unwrap(
      await ctx.supabase.rpc("next_document_number", { p_org: ctx.org.id, p_prefix: "PO" }),
      "Generate PO number",
    ) as string;

    const { lines, totals } = calculateOrderTotals(
      data.items.map((i) => ({
        quantity: i.quantity,
        unitPrice: i.unit_price,
        discountPct: i.discount_pct,
        taxPct: i.tax_pct,
      })),
      data.delivery_charges,
      data.other_charges,
    );

    const po = unwrap(
      await ctx.supabase
        .from("purchase_orders")
        .insert({
          organization_id: ctx.org.id,
          po_number: poNumber,
          supplier_id: data.supplier_id,
          status: "draft",
          order_date: data.order_date,
          expected_delivery_date: data.expected_delivery_date || null,
          delivery_address: data.delivery_address || null,
          payment_terms: data.payment_terms || null,
          currency: ctx.org.currency,
          category: data.category || null,
          project: data.project || null,
          project_id: data.project_id || null,
          subtotal: totals.subtotal,
          discount_total: totals.discountTotal,
          tax_total: totals.taxTotal,
          delivery_charges: totals.deliveryCharges,
          other_charges: totals.otherCharges,
          total_amount: totals.totalAmount,
          notes: data.notes || null,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create PO",
    );

    unwrap(
      await ctx.supabase.from("purchase_order_items").insert(
        data.items.map((i, idx) => ({
          organization_id: ctx.org.id,
          purchase_order_id: po.id,
          line_no: idx + 1,
          product_name: i.product_name,
          description: i.description || null,
          quantity: i.quantity,
          unit: i.unit,
          unit_price: i.unit_price,
          discount_pct: i.discount_pct,
          tax_pct: i.tax_pct,
          line_subtotal: lines[idx].subtotal,
          tax_amount: lines[idx].taxAmount,
          line_total: lines[idx].lineTotal,
        })),
      ),
      "Insert PO items",
    );

    await audit(ctx, "po.created", "purchase_order", po.id, { po_number: poNumber });
    revalidatePath("/purchase");
    return po;
  }, "Purchase order created");
}

export async function transitionPurchaseOrderAction(poId: string, to: POStatus, comment?: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const po = unwrap(
      await ctx.supabase.rpc("transition_purchase_order", { p_po: poId, p_to: to, p_comment: comment || null }),
      "Transition purchase order",
    );
    await audit(ctx, `po.status_${to}`, "purchase_order", poId, { to, comment });
    revalidatePath("/purchase");
    revalidatePath("/approvals");
    revalidatePath(`/purchase/orders/${poId}`);
    revalidatePath("/spendiq");
    return po;
  }, `Purchase order marked as ${to.replace(/_/g, " ")}`);
}

const grnSchema = z.object({
  purchase_order_id: z.string().uuid(),
  receipt_date: z.string().default(() => todayISO()),
  delivery_note_ref: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z
    .array(
      z.object({
        purchase_order_item_id: z.string().uuid(),
        quantity_received: z.coerce.number().min(0),
        quantity_damaged: z.coerce.number().min(0).default(0),
        quantity_rejected: z.coerce.number().min(0).default(0),
        notes: z.string().trim().nullable().optional(),
      }),
    )
    .min(1),
});

export async function recordGoodsReceiptAction(input: z.infer<typeof grnSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(grnSchema, input);
    const grnId = unwrap(
      await ctx.supabase.rpc("record_goods_receipt", {
        p_po: data.purchase_order_id,
        p_receipt_date: data.receipt_date,
        p_items: data.items,
        p_notes: data.notes || null,
        p_delivery_note_ref: data.delivery_note_ref || null,
      }),
      "Record goods receipt",
    ) as string;

    await audit(ctx, "grn.recorded", "goods_receipt", grnId, { purchase_order_id: data.purchase_order_id });
    revalidatePath("/purchase");
    revalidatePath(`/purchase/orders/${data.purchase_order_id}`);
    revalidatePath("/suppliers");
    return { id: grnId };
  }, "Goods receipt recorded");
}

const invoiceSchema = z.object({
  invoice_number: z.string().trim().min(1, "Invoice number is required").max(100),
  supplier_id: z.string().uuid().nullable().optional(),
  purchase_order_id: z.string().uuid().nullable().optional(),
  invoice_date: z.string().default(() => todayISO()),
  due_date: z.string().nullable().optional(),
  delivery_charges: z.coerce.number().min(0).default(0),
  other_charges: z.coerce.number().min(0).default(0),
  items: z
    .array(
      z.object({
        purchase_order_item_id: z.string().uuid().nullable().optional(),
        product_name: z.string().trim().min(1),
        quantity: z.coerce.number().min(0),
        unit: z.string().trim().default("units"),
        unit_price: z.coerce.number().min(0),
        tax_pct: z.coerce.number().min(0).max(100).default(18),
      }),
    )
    .min(1, "At least one invoice line is required"),
});

export async function createInvoiceAndReconcileAction(input: z.infer<typeof invoiceSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(invoiceSchema, input);

    const { lines, totals } = calculateOrderTotals(
      data.items.map((i) => ({ quantity: i.quantity, unitPrice: i.unit_price, taxPct: i.tax_pct })),
      data.delivery_charges,
      data.other_charges,
    );

    const inv = unwrap(
      await ctx.supabase
        .from("invoices")
        .insert({
          organization_id: ctx.org.id,
          invoice_number: data.invoice_number,
          supplier_id: data.supplier_id || null,
          purchase_order_id: data.purchase_order_id || null,
          invoice_date: data.invoice_date,
          due_date: data.due_date || null,
          currency: ctx.org.currency,
          subtotal: totals.subtotal,
          tax_total: totals.taxTotal,
          delivery_charges: totals.deliveryCharges,
          other_charges: totals.otherCharges,
          total_amount: totals.totalAmount,
          status: "received",
          extraction_method: "manual",
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create invoice",
    ) as Invoice;

    const invItems = unwrap(
      await ctx.supabase
        .from("invoice_items")
        .insert(
          data.items.map((i, idx) => ({
            organization_id: ctx.org.id,
            invoice_id: inv.id,
            purchase_order_item_id: i.purchase_order_item_id || null,
            line_no: idx + 1,
            product_name: i.product_name,
            quantity: i.quantity,
            unit: i.unit,
            unit_price: i.unit_price,
            tax_pct: i.tax_pct,
            line_total: lines[idx].lineTotal,
          })),
        )
        .select("*"),
      "Insert invoice items",
    ) as InvoiceItem[];

    // Run deterministic three-way match
    let po: PurchaseOrder | null = null;
    let poItems: PurchaseOrderItem[] = [];
    let hasGrn = false;

    if (inv.purchase_order_id) {
      const [{ data: poRow }, { data: poiRows }, { data: grnRows }] = await Promise.all([
        ctx.supabase.from("purchase_orders").select("*").eq("id", inv.purchase_order_id).maybeSingle(),
        ctx.supabase.from("purchase_order_items").select("*").eq("purchase_order_id", inv.purchase_order_id),
        ctx.supabase
          .from("goods_receipts")
          .select("id")
          .eq("purchase_order_id", inv.purchase_order_id)
          .eq("status", "recorded")
          .limit(1),
      ]);
      po = (poRow as PurchaseOrder) ?? null;
      poItems = (poiRows ?? []) as PurchaseOrderItem[];
      hasGrn = (grnRows ?? []).length > 0;
    }

    const { data: dups } = await ctx.supabase
      .from("invoices")
      .select("id")
      .eq("organization_id", ctx.org.id)
      .ilike("invoice_number", inv.invoice_number)
      .neq("id", inv.id);

    const match = runThreeWayMatch({
      invoice: inv,
      invoiceItems: invItems,
      po,
      poItems,
      hasGrn,
      duplicateInvoiceIds: (dups ?? []).map((d) => d.id),
    });

    if (match.discrepancies.length > 0) {
      unwrap(
        await ctx.supabase.from("invoice_discrepancies").insert(
          match.discrepancies.map((d) => ({
            organization_id: ctx.org.id,
            invoice_id: inv.id,
            invoice_item_id: d.invoice_item_id ?? null,
            purchase_order_item_id: d.purchase_order_item_id ?? null,
            type: d.type,
            severity: d.severity,
            field: d.field,
            expected_value: d.expected_value,
            actual_value: d.actual_value,
            disputed_amount: d.disputed_amount,
            description: d.description,
          })),
        ),
        "Save discrepancies",
      );

      await notify(ctx, {
        type: "invoice_discrepancy",
        severity: "warning",
        title: `Invoice ${inv.invoice_number} flagged for review`,
        body: `${match.discrepancies.length} discrepancy(ies) detected. Disputed amount: ${ctx.org.currency} ${match.disputedAmount.toLocaleString("en-IN")}.`,
        link: `/purchase/invoices/${inv.id}`,
      });
    }

    await ctx.supabase
      .from("invoices")
      .update({
        match_status: match.matchStatus,
        status: match.matchStatus === "discrepancy" ? "discrepancy" : "matched",
        disputed_amount: match.disputedAmount,
        matched_at: new Date().toISOString(),
      })
      .eq("id", inv.id);

    await audit(ctx, "invoice.reconciled", "invoice", inv.id, {
      match_status: match.matchStatus,
      discrepancies: match.discrepancies.length,
      disputed_amount: match.disputedAmount,
    });

    revalidatePath("/purchase");
    revalidatePath(`/purchase/invoices/${inv.id}`);
    return { id: inv.id, matchStatus: match.matchStatus, disputedAmount: match.disputedAmount };
  }, "Invoice recorded and reconciled");
}

export async function reviewInvoiceAction(invoiceId: string, decision: "approved" | "rejected" | "on_hold", notes?: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    if (decision === "approved") {
      const { data: openDisc } = await ctx.supabase
        .from("invoice_discrepancies")
        .select("id")
        .eq("invoice_id", invoiceId)
        .eq("status", "open");
      if ((openDisc ?? []).length > 0 && !notes?.trim()) {
        throw new Error("Open discrepancies exist. Resolve them or provide an explicit approval note.");
      }
    }
    unwrap(
      await ctx.supabase
        .from("invoices")
        .update({ status: decision, reviewed_by: ctx.user.id, reviewed_at: new Date().toISOString(), review_notes: notes || null })
        .eq("id", invoiceId)
        .eq("organization_id", ctx.org.id),
      "Review invoice",
    );
    await audit(ctx, `invoice.${decision}`, "invoice", invoiceId, { notes });
    revalidatePath("/purchase");
    revalidatePath("/approvals");
    revalidatePath(`/purchase/invoices/${invoiceId}`);
    return { ok: true };
  }, `Invoice marked as ${decision.replace(/_/g, " ")}`);
}

export async function resolveDiscrepancyAction(discrepancyId: string, invoiceId: string, status: "resolved" | "waived", note: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    unwrap(
      await ctx.supabase
        .from("invoice_discrepancies")
        .update({ status, resolution_note: note, resolved_by: ctx.user.id, resolved_at: new Date().toISOString() })
        .eq("id", discrepancyId)
        .eq("organization_id", ctx.org.id),
      "Resolve discrepancy",
    );
    await audit(ctx, `discrepancy.${status}`, "invoice_discrepancy", discrepancyId, { note });
    revalidatePath(`/purchase/invoices/${invoiceId}`);
    return { ok: true };
  }, "Discrepancy updated");
}
