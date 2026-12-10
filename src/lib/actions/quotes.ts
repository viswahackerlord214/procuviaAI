"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit, notify } from "@/lib/services/audit";
import { calculateOrderTotals } from "@/lib/services/finance";
import { extractRawContent, storeDocument } from "@/lib/services/documents";
import { extractQuotationDocument } from "@/lib/services/extraction";
import { DEFAULT_WEIGHTS, generateComparisonRecommendation, normalizeProductName } from "@/lib/services/comparison";
import type { CriteriaWeights, Quotation, QuotationItem } from "@/lib/types";
import { todayISO, toNumber } from "@/lib/utils";

const sessionSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  project: z.string().trim().max(80).nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
});

export async function createSessionAction(input: z.infer<typeof sessionSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(sessionSchema, input);
    const row = unwrap(
      await ctx.supabase
        .from("comparison_sessions")
        .insert({
          organization_id: ctx.org.id,
          title: data.title,
          description: data.description || null,
          category: data.category || null,
          project: data.project || null,
          project_id: data.project_id || null,
          criteria_weights: DEFAULT_WEIGHTS,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create comparison session",
    );
    await audit(ctx, "session.created", "comparison_session", row.id, { title: data.title });
    revalidatePath("/quotes");
    return row;
  }, "Comparison session created");
}

const manualQuotationSchema = z.object({
  session_id: z.string().uuid(),
  supplier_id: z.string().uuid().nullable().optional(),
  supplier_name_raw: z.string().trim().min(1, "Supplier name is required"),
  quotation_number: z.string().trim().nullable().optional(),
  quotation_date: z.string().nullable().optional(),
  delivery_charges: z.coerce.number().min(0).default(0),
  other_charges: z.coerce.number().min(0).default(0),
  delivery_days: z.coerce.number().int().min(0).nullable().optional(),
  delivery_timeline: z.string().trim().nullable().optional(),
  warranty: z.string().trim().nullable().optional(),
  warranty_months: z.coerce.number().int().min(0).nullable().optional(),
  payment_terms: z.string().trim().nullable().optional(),
  payment_days: z.coerce.number().int().min(0).nullable().optional(),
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
    .min(1, "At least one line item is required"),
});

export async function addManualQuotationAction(input: z.infer<typeof manualQuotationSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(manualQuotationSchema, input);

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

    const quote = unwrap(
      await ctx.supabase
        .from("quotations")
        .insert({
          organization_id: ctx.org.id,
          session_id: data.session_id,
          supplier_id: data.supplier_id || null,
          supplier_name_raw: data.supplier_name_raw,
          quotation_number: data.quotation_number || null,
          quotation_date: data.quotation_date || todayISO(),
          currency: ctx.org.currency,
          subtotal: totals.subtotal,
          discount_total: totals.discountTotal,
          tax_total: totals.taxTotal,
          delivery_charges: totals.deliveryCharges,
          other_charges: totals.otherCharges,
          total_amount: totals.totalAmount,
          delivery_days: data.delivery_days ?? null,
          delivery_timeline: data.delivery_timeline || (data.delivery_days != null ? `${data.delivery_days} days` : null),
          warranty: data.warranty || null,
          warranty_months: data.warranty_months ?? null,
          payment_terms: data.payment_terms || null,
          payment_days: data.payment_days ?? null,
          status: "verified",
          extraction_method: "manual",
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create quotation",
    );

    const itemRows = data.items.map((it, idx) => {
      const norm = normalizeProductName(it.product_name, it.description);
      return {
        organization_id: ctx.org.id,
        quotation_id: quote.id,
        line_no: idx + 1,
        product_name: it.product_name,
        description: it.description || null,
        normalized_key: norm.canonicalKey,
        specs: { dimensions: norm.dimensions, grade: norm.grade },
        quantity: it.quantity,
        unit: it.unit,
        unit_price: it.unit_price,
        discount_pct: it.discount_pct,
        discount_amount: lines[idx].discount,
        tax_pct: it.tax_pct,
        line_total: lines[idx].lineTotal,
      };
    });

    unwrap(await ctx.supabase.from("quotation_items").insert(itemRows), "Insert quotation items");
    await audit(ctx, "quotation.added", "quotation", quote.id, { session_id: data.session_id, supplier: data.supplier_name_raw });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${data.session_id}`);
    return quote;
  }, "Quotation added");
}

/** Upload a quotation file (PDF, Excel, CSV, Image), store it securely, and extract fields. */
export async function uploadQuotationFileAction(sessionId: string, formData: FormData) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const file = formData.get("file");
    if (!(file instanceof File)) throw new Error("No file provided");

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await extractRawContent(buffer, file.name, file.type);
    const doc = await storeDocument(ctx, {
      buffer,
      fileName: file.name,
      mimeType: file.type,
      docType: "quotation",
      extractedText: parsed.text || undefined,
    });

    const extraction = await extractQuotationDocument(ctx, parsed, { fileName: file.name, documentId: doc.id });
    const q = extraction.extracted;

    // Try matching supplier by name
    let supplierId: string | null = null;
    if (q.supplier_name) {
      const { data: match } = await ctx.supabase
        .from("suppliers")
        .select("id")
        .eq("organization_id", ctx.org.id)
        .ilike("name", `%${q.supplier_name.slice(0, 40)}%`)
        .limit(1)
        .maybeSingle();
      supplierId = match?.id ?? null;
    }

    const quote = unwrap(
      await ctx.supabase
        .from("quotations")
        .insert({
          organization_id: ctx.org.id,
          session_id: sessionId,
          supplier_id: supplierId,
          document_id: doc.id,
          supplier_name_raw: q.supplier_name || file.name.replace(/\.[^.]+$/, ""),
          supplier_contact: q.supplier_contact ?? {},
          quotation_number: q.quotation_number || null,
          quotation_date: q.quotation_date || null,
          currency: q.currency || ctx.org.currency,
          subtotal: extraction.totals.subtotal,
          discount_total: extraction.totals.discountTotal,
          tax_total: extraction.totals.taxTotal,
          delivery_charges: extraction.totals.deliveryCharges,
          other_charges: extraction.totals.otherCharges,
          total_amount: extraction.totals.totalAmount,
          delivery_days: q.delivery_days ?? null,
          delivery_timeline: q.delivery_timeline || null,
          warranty: q.warranty || null,
          warranty_months: q.warranty_months ?? null,
          payment_terms: q.payment_terms || null,
          payment_days: q.payment_days ?? null,
          validity_text: q.validity_text || null,
          status: extraction.needsReview ? "needs_review" : "verified",
          extraction_method: extraction.method,
          field_flags: extraction.fieldFlags,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Save extracted quotation",
    );

    if (q.items.length > 0) {
      const { lines } = calculateOrderTotals(
        q.items.map((i) => ({
          quantity: i.quantity ?? 0,
          unitPrice: i.unit_price ?? 0,
          discountPct: i.discount_pct ?? 0,
          taxPct: i.tax_pct ?? 0,
        })),
      );
      unwrap(
        await ctx.supabase.from("quotation_items").insert(
          q.items.map((it, idx) => {
            const norm = normalizeProductName(it.product_name, it.description);
            return {
              organization_id: ctx.org.id,
              quotation_id: quote.id,
              line_no: idx + 1,
              product_name: it.product_name,
              description: it.description || null,
              normalized_key: norm.canonicalKey,
              specs: { dimensions: norm.dimensions, grade: norm.grade },
              quantity: it.quantity ?? null,
              unit: it.unit || "units",
              unit_price: it.unit_price ?? null,
              discount_pct: it.discount_pct ?? 0,
              discount_amount: lines[idx].discount,
              tax_pct: it.tax_pct ?? null,
              line_total: lines[idx].lineTotal,
              source_ref: it.source_ref || null,
            };
          }),
        ),
        "Insert extracted items",
      );
    }

    await ctx.supabase
      .from("documents")
      .update({ status: extraction.needsReview ? "needs_review" : "extracted", extraction: q })
      .eq("id", doc.id);

    await audit(ctx, "quotation.uploaded", "quotation", quote.id, { file: file.name, method: extraction.method });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${sessionId}`);
    return { quotationId: quote.id, method: extraction.method, needsReview: extraction.needsReview };
  }, "Quotation uploaded and extracted");
}

export async function runComparisonAnalysisAction(sessionId: string, weights: CriteriaWeights) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const session = unwrap(
      await ctx.supabase.from("comparison_sessions").select("*").eq("id", sessionId).eq("organization_id", ctx.org.id).single(),
      "Load session",
    );

    const { data: quoteRows } = await ctx.supabase
      .from("quotations")
      .select("*, items:quotation_items(*), supplier:suppliers(name)")
      .eq("session_id", sessionId)
      .eq("organization_id", ctx.org.id);

    const quotations = ((quoteRows ?? []) as unknown as (Quotation & { items: QuotationItem[]; supplier?: { name: string } | null })[]).map(
      (q) => ({ ...q, supplier_name: q.supplier?.name || q.supplier_name_raw || "Unknown Supplier" }),
    );
    if (quotations.length === 0) throw new Error("Add at least one quotation before running analysis");

    await ctx.supabase.from("comparison_sessions").update({ criteria_weights: weights, status: "analyzing" }).eq("id", sessionId);

    const rec = await generateComparisonRecommendation(ctx, {
      sessionId,
      sessionTitle: session.title,
      quotations,
      weights,
    });

    const saved = unwrap(
      await ctx.supabase
        .from("comparison_results")
        .insert({
          organization_id: ctx.org.id,
          session_id: sessionId,
          execution_id: rec.executionId === "unlogged" ? null : rec.executionId,
          weights,
          scores: rec.scores,
          product_matches: rec.productMatches,
          recommended_quotation_id: rec.recommendedQuotationId,
          recommended_supplier_id: rec.recommendedSupplierId,
          summary: rec.summary,
          explanation: rec.explanation,
          advantages: rec.advantages,
          disadvantages: rec.disadvantages,
          risks: rec.risks,
          evidence: rec.evidence,
          generated_by: rec.generatedBy,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Save comparison result",
    );

    await ctx.supabase.from("comparison_sessions").update({ status: "ready" }).eq("id", sessionId);
    await audit(ctx, "session.analyzed", "comparison_session", sessionId, { generated_by: rec.generatedBy });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${sessionId}`);
    return saved;
  }, "Comparison analysis complete");
}

export async function decideQuotationAction(input: {
  sessionId: string;
  quotationId: string;
  action: "approve" | "reject" | "request_clarification" | "comment";
  comment?: string;
}) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    unwrap(
      await ctx.supabase.from("quotation_approvals").insert({
        organization_id: ctx.org.id,
        session_id: input.sessionId,
        quotation_id: input.quotationId,
        action: input.action,
        comment: input.comment || null,
        actor_id: ctx.user.id,
      }),
      "Record decision",
    );

    if (input.action === "approve") {
      await ctx.supabase
        .from("comparison_sessions")
        .update({ status: "approved", selected_quotation_id: input.quotationId, decided_by: ctx.user.id, decided_at: new Date().toISOString() })
        .eq("id", input.sessionId);
      await ctx.supabase.from("quotations").update({ status: "approved" }).eq("id", input.quotationId);
      await notify(ctx, {
        type: "quotation_approved",
        severity: "success",
        title: "Quotation approved",
        body: "A supplier quotation has been approved and is ready for PO generation.",
        link: `/quotes/${input.sessionId}`,
      });
    } else if (input.action === "reject") {
      await ctx.supabase.from("quotations").update({ status: "rejected" }).eq("id", input.quotationId);
    } else if (input.action === "request_clarification") {
      await ctx.supabase.from("comparison_sessions").update({ status: "clarification" }).eq("id", input.sessionId);
    }

    await audit(ctx, `quotation.${input.action}`, "quotation", input.quotationId, { session_id: input.sessionId, comment: input.comment });
    revalidatePath("/quotes");
    revalidatePath("/approvals");
    revalidatePath(`/quotes/${input.sessionId}`);
    return { ok: true };
  }, "Decision recorded");
}

export async function generatePOFromQuotationAction(sessionId: string, quotationId: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const quote = unwrap(
      await ctx.supabase
        .from("quotations")
        .select("*, items:quotation_items(*)")
        .eq("id", quotationId)
        .eq("organization_id", ctx.org.id)
        .single(),
      "Load quotation",
    ) as unknown as Quotation & { items: QuotationItem[] };

    let supplierId = quote.supplier_id;
    if (!supplierId) {
      const createdSup = unwrap(
        await ctx.supabase
          .from("suppliers")
          .insert({
            organization_id: ctx.org.id,
            name: quote.supplier_name_raw || "Unnamed Supplier",
            payment_terms: quote.payment_terms,
            created_by: ctx.user.id,
          })
          .select("id")
          .single(),
        "Create supplier from quotation",
      );
      supplierId = createdSup.id;
      await ctx.supabase.from("quotations").update({ supplier_id: supplierId }).eq("id", quotationId);
    }

    const poNumber = unwrap(
      await ctx.supabase.rpc("next_document_number", { p_org: ctx.org.id, p_prefix: "PO" }),
      "Generate PO number",
    ) as string;

    const { lines, totals } = calculateOrderTotals(
      quote.items.map((i) => ({
        quantity: toNumber(i.quantity) ?? 1,
        unitPrice: toNumber(i.unit_price) ?? 0,
        discountPct: toNumber(i.discount_pct) ?? 0,
        taxPct: toNumber(i.tax_pct) ?? 0,
      })),
      toNumber(quote.delivery_charges) ?? 0,
      toNumber(quote.other_charges) ?? 0,
    );

    const expectedDate =
      quote.delivery_days != null
        ? new Date(Date.now() + quote.delivery_days * 86400000).toISOString().slice(0, 10)
        : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

    const { data: sessionRow } = await ctx.supabase
      .from("comparison_sessions")
      .select("category, project, project_id")
      .eq("id", sessionId)
      .maybeSingle();

    const po = unwrap(
      await ctx.supabase
        .from("purchase_orders")
        .insert({
          organization_id: ctx.org.id,
          po_number: poNumber,
          supplier_id: supplierId,
          quotation_id: quotationId,
          session_id: sessionId,
          status: "draft",
          order_date: todayISO(),
          expected_delivery_date: expectedDate,
          payment_terms: quote.payment_terms,
          currency: quote.currency || ctx.org.currency,
          category: sessionRow?.category || null,
          project: sessionRow?.project || null,
          project_id: sessionRow?.project_id || null,
          subtotal: totals.subtotal,
          discount_total: totals.discountTotal,
          tax_total: totals.taxTotal,
          delivery_charges: totals.deliveryCharges,
          other_charges: totals.otherCharges,
          total_amount: totals.totalAmount,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create purchase order",
    );

    if (quote.items.length > 0) {
      unwrap(
        await ctx.supabase.from("purchase_order_items").insert(
          quote.items.map((i, idx) => ({
            organization_id: ctx.org.id,
            purchase_order_id: po.id,
            line_no: idx + 1,
            quotation_item_id: i.id,
            product_name: i.product_name,
            description: i.description,
            quantity: toNumber(i.quantity) ?? 1,
            unit: i.unit || "units",
            unit_price: toNumber(i.unit_price) ?? 0,
            discount_pct: toNumber(i.discount_pct) ?? 0,
            tax_pct: toNumber(i.tax_pct) ?? 0,
            line_subtotal: lines[idx].subtotal,
            tax_amount: lines[idx].taxAmount,
            line_total: lines[idx].lineTotal,
          })),
        ),
        "Insert PO items",
      );
    }

    await audit(ctx, "po.created_from_quotation", "purchase_order", po.id, { po_number: poNumber, quotation_id: quotationId });
    revalidatePath("/purchase");
    revalidatePath(`/quotes/${sessionId}`);
    return po;
  }, "Purchase order generated");
}
