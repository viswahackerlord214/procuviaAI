import { z } from "zod";
import type { OrgContext } from "@/lib/auth/context";
import { isAIConfigured } from "@/lib/env";
import { callStructuredJSON, UNTRUSTED_DOC_GUARD, withAgentExecution, wrapUntrustedDocument } from "@/lib/ai/harness";
import type { FieldFlag } from "@/lib/types";
import { calculateOrderTotals } from "./finance";
import type { ParsedDocumentContent } from "./documents";

export const extractedQuotationItemSchema = z.object({
  product_name: z.string().min(1),
  description: z.string().nullable().optional(),
  quantity: z.coerce.number().positive().nullable().optional(),
  unit: z.string().nullable().optional(),
  unit_price: z.coerce.number().nonnegative().nullable().optional(),
  discount_pct: z.coerce.number().min(0).max(100).nullable().optional(),
  tax_pct: z.coerce.number().min(0).max(100).nullable().optional(),
  source_ref: z.string().nullable().optional(),
});

export const extractedQuotationSchema = z.object({
  supplier_name: z.string().nullable().optional(),
  supplier_contact: z
    .object({
      person: z.string().nullable().optional(),
      email: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
      address: z.string().nullable().optional(),
    })
    .optional(),
  quotation_number: z.string().nullable().optional(),
  quotation_date: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  delivery_charges: z.coerce.number().nonnegative().nullable().optional(),
  other_charges: z.coerce.number().nonnegative().nullable().optional(),
  delivery_timeline: z.string().nullable().optional(),
  delivery_days: z.coerce.number().int().nonnegative().nullable().optional(),
  warranty: z.string().nullable().optional(),
  warranty_months: z.coerce.number().int().nonnegative().nullable().optional(),
  payment_terms: z.string().nullable().optional(),
  payment_days: z.coerce.number().int().nonnegative().nullable().optional(),
  validity_text: z.string().nullable().optional(),
  items: z.array(extractedQuotationItemSchema).default([]),
});

export type ExtractedQuotation = z.infer<typeof extractedQuotationSchema>;

export const extractedInvoiceSchema = z.object({
  supplier_name: z.string().nullable().optional(),
  invoice_number: z.string().nullable().optional(),
  po_number: z.string().nullable().optional(),
  invoice_date: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  delivery_charges: z.coerce.number().nonnegative().nullable().optional(),
  other_charges: z.coerce.number().nonnegative().nullable().optional(),
  items: z
    .array(
      z.object({
        product_name: z.string().min(1),
        quantity: z.coerce.number().nonnegative().default(0),
        unit: z.string().nullable().optional(),
        unit_price: z.coerce.number().nonnegative().default(0),
        tax_pct: z.coerce.number().min(0).max(100).default(0),
      }),
    )
    .default([]),
});

export type ExtractedInvoice = z.infer<typeof extractedInvoiceSchema>;

function parseNum(v: string | undefined): number | null {
  if (!v) return null;
  const cleaned = v.replace(/[₹$,\s%]/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Deterministic spreadsheet / text heuristic parser (used when AI is unconfigured or for CSV/Excel). */
export function heuristicParseQuotation(content: ParsedDocumentContent, defaultCurrency = "INR"): ExtractedQuotation {
  if (content.rows && content.rows.length > 0) {
    const first = content.rows[0];
    const pick = (row: Record<string, string>, keys: string[]) => {
      for (const k of Object.keys(row)) {
        const lk = k.toLowerCase();
        if (keys.some((needle) => lk.includes(needle))) {
          const val = String(row[k] ?? "").trim();
          if (val) return val;
        }
      }
      return undefined;
    };

    const items = content.rows
      .map((r, idx) => {
        const name = pick(r, ["product", "item", "material", "description", "sku"]);
        if (!name) return null;
        return {
          product_name: name,
          description: pick(r, ["spec", "desc", "details"]) ?? null,
          quantity: parseNum(pick(r, ["qty", "quantity"])),
          unit: pick(r, ["unit", "uom"]) ?? "units",
          unit_price: parseNum(pick(r, ["unit_price", "unit price", "rate", "price"])),
          discount_pct: parseNum(pick(r, ["discount"])) ?? 0,
          tax_pct: parseNum(pick(r, ["tax", "gst", "vat"])),
          source_ref: `Row ${idx + 2}`,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      supplier_name: pick(first, ["supplier", "vendor", "company"]) ?? null,
      quotation_number: pick(first, ["quote", "quotation", "ref"]) ?? null,
      quotation_date: pick(first, ["date"]) ?? null,
      currency: defaultCurrency,
      delivery_charges: parseNum(pick(first, ["delivery", "freight", "shipping"])),
      other_charges: parseNum(pick(first, ["other", "handling"])),
      delivery_timeline: pick(first, ["timeline", "lead", "delivery_time"]) ?? null,
      delivery_days: parseNum(pick(first, ["delivery_days", "lead_days"])) as number | null,
      warranty: pick(first, ["warranty"]) ?? null,
      payment_terms: pick(first, ["payment"]) ?? null,
      validity_text: pick(first, ["valid"]) ?? null,
      items,
    };
  }

  // Regex heuristic for plain text / PDF text
  const text = content.text || "";
  const matchField = (re: RegExp) => text.match(re)?.[1]?.trim() ?? null;
  const supplier_name = matchField(/(?:supplier|vendor|from|company)\s*[:\-]\s*([^\n]+)/i);
  const quotation_number = matchField(/(?:quotation\s*(?:no|number|#)|quote\s*(?:no|#))\s*[:\-]?\s*([A-Z0-9\-\/]+)/i);
  const delivery_timeline = matchField(/(?:delivery\s*(?:time|timeline)|lead\s*time)\s*[:\-]\s*([^\n]+)/i);
  const deliveryDaysMatch = delivery_timeline?.match(/(\d+)\s*day/i) ?? text.match(/delivery\s*in\s*(\d+)\s*day/i);
  const warranty = matchField(/warranty\s*[:\-]\s*([^\n]+)/i);
  const warrantyMonthsMatch = warranty?.match(/(\d+)\s*month/i);
  const payment_terms = matchField(/payment\s*(?:terms)?\s*[:\-]\s*([^\n]+)/i);
  const deliveryChargeStr = matchField(/(?:delivery|freight|shipping)\s*(?:charges|cost|fee)?\s*[:\-]\s*(?:₹|INR|Rs\.?|\$)?\s*([0-9,]+(?:\.\d+)?)/i);
  const taxStr = matchField(/(?:gst|tax|vat)\s*[:\-@]?\s*(\d+(?:\.\d+)?)\s*%/i);

  // Try to detect line items like "TMT Steel Rod 12mm | 100 units | 5000" or "100 x 5000"
  const items: ExtractedQuotation["items"] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z][A-Za-z0-9\s\-\/().]{2,60}?)\s*(?:\||\t|  +)\s*(\d+(?:\.\d+)?)\s*([A-Za-z]+)?\s*(?:\||\t|  +|x|@)\s*(?:₹|Rs\.?|INR|\$)?\s*([0-9,]+(?:\.\d+)?)/i);
    if (m) {
      items.push({
        product_name: m[1].trim(),
        quantity: Number(m[2]),
        unit: m[3]?.trim() || "units",
        unit_price: parseNum(m[4]),
        discount_pct: 0,
        tax_pct: taxStr ? Number(taxStr) : null,
        source_ref: line.trim().slice(0, 80),
      });
    }
  }

  return {
    supplier_name,
    quotation_number,
    quotation_date: null,
    currency: defaultCurrency,
    delivery_charges: parseNum(deliveryChargeStr ?? undefined),
    other_charges: null,
    delivery_timeline,
    delivery_days: deliveryDaysMatch ? Number(deliveryDaysMatch[1]) : null,
    warranty,
    warranty_months: warrantyMonthsMatch ? Number(warrantyMonthsMatch[1]) : null,
    payment_terms,
    payment_days: null,
    validity_text: matchField(/valid(?:ity)?\s*[:\-]\s*([^\n]+)/i),
    items,
  };
}

/** Validate extracted quotation fields and produce explicit review flags (never silently invent). */
export function validateQuotationExtraction(q: ExtractedQuotation): {
  fieldFlags: Record<string, FieldFlag>;
  needsReview: boolean;
  totals: ReturnType<typeof calculateOrderTotals>["totals"];
} {
  const fieldFlags: Record<string, FieldFlag> = {};
  const requiredFields: [string, unknown, string][] = [
    ["supplier_name", q.supplier_name, "Supplier name not found in document"],
    ["quotation_number", q.quotation_number, "Quotation number missing"],
    ["delivery_timeline", q.delivery_timeline ?? q.delivery_days, "Delivery timeline not specified"],
    ["payment_terms", q.payment_terms, "Payment terms not specified"],
    ["warranty", q.warranty, "Warranty terms not specified"],
  ];

  let needsReview = false;
  for (const [key, val, reason] of requiredFields) {
    if (val === null || val === undefined || val === "") {
      fieldFlags[key] = { status: "missing", reason };
      if (key === "supplier_name") needsReview = true;
    } else {
      fieldFlags[key] = { status: "ok" };
    }
  }

  if (q.items.length === 0) {
    fieldFlags.items = { status: "missing", reason: "No line items could be extracted — manual entry required" };
    needsReview = true;
  } else {
    const incomplete = q.items.some((i) => i.quantity == null || i.unit_price == null);
    if (incomplete) {
      fieldFlags.items = { status: "uncertain", reason: "One or more line items are missing quantity or unit price" };
      needsReview = true;
    }
  }

  const { totals } = calculateOrderTotals(
    q.items.map((i) => ({
      quantity: i.quantity ?? 0,
      unitPrice: i.unit_price ?? 0,
      discountPct: i.discount_pct ?? 0,
      taxPct: i.tax_pct ?? 0,
    })),
    q.delivery_charges ?? 0,
    q.other_charges ?? 0,
  );

  return { fieldFlags, needsReview, totals };
}

/** Document Intelligence Agent: extracts structured quotation data. */
export async function extractQuotationDocument(
  ctx: OrgContext,
  content: ParsedDocumentContent,
  opts: { fileName: string; documentId?: string },
): Promise<{
  extracted: ExtractedQuotation;
  method: "ai" | "heuristic" | "spreadsheet";
  fieldFlags: Record<string, FieldFlag>;
  needsReview: boolean;
  totals: ReturnType<typeof calculateOrderTotals>["totals"];
  executionId: string;
}> {
  const useAI = isAIConfigured() && (content.sourceKind !== "csv" && content.sourceKind !== "excel" || content.text.length > 0);
  const mode: "ai" | "deterministic" = useAI ? "ai" : "deterministic";

  const { executionId, result } = await withAgentExecution(
    ctx,
    {
      agent: "document_intelligence",
      task: "extract_quotation",
      mode,
      inputRef: { document_id: opts.documentId, file_name: opts.fileName, kind: content.sourceKind },
      inputSummary: `Extract quotation from ${opts.fileName}`,
    },
    async (logger) => {
      if (useAI) {
        const prompt = `Extract all supplier quotation fields from the uploaded document into JSON matching this schema:
{
  "supplier_name": string | null,
  "supplier_contact": { "person": string|null, "email": string|null, "phone": string|null, "address": string|null },
  "quotation_number": string | null,
  "quotation_date": "YYYY-MM-DD" | null,
  "currency": string | null,
  "delivery_charges": number | null,
  "other_charges": number | null,
  "delivery_timeline": string | null,
  "delivery_days": integer | null,
  "warranty": string | null,
  "warranty_months": integer | null,
  "payment_terms": string | null,
  "payment_days": integer | null,
  "validity_text": string | null,
  "items": [{ "product_name": string, "description": string|null, "quantity": number|null, "unit": string|null, "unit_price": number|null, "discount_pct": number|null, "tax_pct": number|null, "source_ref": string|null }]
}
Return null for any field not explicitly present. Never fabricate numbers.

${content.text ? wrapUntrustedDocument(content.text) : "Extract from the attached quotation image."}`;

        const data = await callStructuredJSON(logger, {
          system: `You are Procuvia's Document Intelligence Agent. ${UNTRUSTED_DOC_GUARD}`,
          user: prompt,
          imageDataUrl: content.imageDataUrl,
          schema: extractedQuotationSchema,
        });
        return { extracted: data, method: "ai" as const };
      }

      await logger.step("deterministic", content.rows ? "spreadsheet_parser" : "regex_heuristic_parser");
      const data = heuristicParseQuotation(content, ctx.org.currency);
      return {
        extracted: data,
        method: content.rows ? ("spreadsheet" as const) : ("heuristic" as const),
      };
    },
  );

  const validation = validateQuotationExtraction(result.extracted);
  return {
    extracted: result.extracted,
    method: result.method,
    ...validation,
    executionId,
  };
}
