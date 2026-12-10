"use server";

import { revalidatePath } from "next/cache";
import { requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { normalizeProductName } from "@/lib/services/comparison";
import { heuristicParseQuotation } from "@/lib/services/extraction";
import { runThreeWayMatch } from "@/lib/services/reconciliation";
import { EXTRACTION_EVAL_CASES, NORMALIZATION_EVAL_CASES, RECONCILIATION_EVAL_CASES } from "@/lib/evals/datasets";
import type { Invoice, InvoiceItem, PurchaseOrder, PurchaseOrderItem } from "@/lib/types";

/**
 * Executes the real evaluation suite against Procuvia's engines and persists
 * measured scores to `eval_runs` and `eval_results`.
 */
export async function runEvaluationSuiteAction(name = "Core Procurement Eval Suite") {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const started = Date.now();

    const run = unwrap(
      await ctx.supabase
        .from("eval_runs")
        .insert({
          organization_id: ctx.org.id,
          name,
          suite: "core_v1",
          mode: "deterministic",
          model: "deterministic-engine",
          prompt_version: "v1",
          status: "running",
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create eval run",
    );

    const results: {
      case_id: string;
      task: string;
      expected: unknown;
      actual: unknown;
      scores: Record<string, number>;
      passed: boolean;
      duration_ms: number;
    }[] = [];

    // 1. Product Normalization cases
    for (const c of NORMALIZATION_EVAL_CASES) {
      const t0 = Date.now();
      const keys = c.inputs.map((inp) => normalizeProductName(inp).canonicalKey);
      const hits = keys.filter((k) => k === c.expectedCanonicalKey).length;
      const acc = hits / c.inputs.length;
      results.push({
        case_id: c.id,
        task: "product_normalization",
        expected: { canonicalKey: c.expectedCanonicalKey },
        actual: { keys },
        scores: { accuracy: acc },
        passed: acc === 1,
        duration_ms: Date.now() - t0,
      });
    }

    // 2. Three-Way Reconciliation cases
    for (const c of RECONCILIATION_EVAL_CASES) {
      const t0 = Date.now();
      const po = { id: "po1", po_number: "PO-EVAL", supplier_id: "s1", delivery_charges: 0, other_charges: 0 } as PurchaseOrder;
      const poItem = {
        id: "poi1",
        product_name: "TMT Steel Rod 12mm",
        quantity: c.poQty,
        received_qty: c.recQty,
        unit_price: c.poPrice,
        tax_pct: c.poTax,
      } as PurchaseOrderItem;
      const inv = { id: "inv1", invoice_number: "INV-EVAL", supplier_id: "s1", purchase_order_id: "po1", delivery_charges: 0, other_charges: 0, total_amount: c.invQty * c.invPrice * (1 + c.invTax / 100) } as Invoice;
      const invItem = {
        id: "invi1",
        purchase_order_item_id: "poi1",
        product_name: "TMT Steel Rod 12mm",
        quantity: c.invQty,
        unit_price: c.invPrice,
        tax_pct: c.invTax,
      } as InvoiceItem;

      const out = runThreeWayMatch({
        invoice: inv,
        invoiceItems: [invItem],
        po,
        poItems: [poItem],
        hasGrn: true,
        duplicateInvoiceIds: [],
      });
      const actualTypes = out.discrepancies.map((d) => d.type);
      const typesMatch =
        actualTypes.length === c.expectedTypes.length && c.expectedTypes.every((t) => actualTypes.includes(t as typeof actualTypes[number]));
      const amountMatch = Math.abs(out.disputedAmount - c.expectedDisputed) < 0.01;

      results.push({
        case_id: c.id,
        task: "invoice_reconciliation",
        expected: { types: c.expectedTypes, disputed: c.expectedDisputed },
        actual: { types: actualTypes, disputed: out.disputedAmount },
        scores: { discrepancy_accuracy: typesMatch && amountMatch ? 1 : 0 },
        passed: typesMatch && amountMatch,
        duration_ms: Date.now() - t0,
      });
    }

    // 3. Document Extraction cases
    for (const c of EXTRACTION_EVAL_CASES) {
      const t0 = Date.now();
      const parsed = heuristicParseQuotation({ text: c.text, sourceKind: "text" }, "INR");
      const checks = [
        parsed.supplier_name === c.expected.supplier_name,
        parsed.quotation_number === c.expected.quotation_number,
        parsed.delivery_days === c.expected.delivery_days,
        parsed.delivery_charges === c.expected.delivery_charges,
        parsed.items.length === c.expected.item_count,
      ];
      const fieldAcc = checks.filter(Boolean).length / checks.length;
      results.push({
        case_id: c.id,
        task: "document_extraction",
        expected: c.expected,
        actual: {
          supplier_name: parsed.supplier_name,
          quotation_number: parsed.quotation_number,
          delivery_days: parsed.delivery_days,
          delivery_charges: parsed.delivery_charges,
          item_count: parsed.items.length,
        },
        scores: { field_accuracy: fieldAcc },
        passed: fieldAcc === 1,
        duration_ms: Date.now() - t0,
      });
    }

    unwrap(
      await ctx.supabase.from("eval_results").insert(
        results.map((r) => ({
          organization_id: ctx.org.id,
          run_id: run.id,
          case_id: r.case_id,
          task: r.task,
          expected: r.expected,
          actual: r.actual,
          scores: r.scores,
          passed: r.passed,
          duration_ms: r.duration_ms,
          cost_usd: 0,
        })),
      ),
      "Save eval results",
    );

    const passed = results.filter((r) => r.passed).length;
    const avgDuration = Math.round((Date.now() - started) / Math.max(1, results.length));

    await ctx.supabase
      .from("eval_runs")
      .update({
        status: "completed",
        total_cases: results.length,
        passed_cases: passed,
        avg_duration_ms: avgDuration,
        metrics: { pass_rate: Number(((passed / results.length) * 100).toFixed(1)) },
        completed_at: new Date().toISOString(),
      })
      .eq("id", run.id);

    revalidatePath("/reports");
    return { runId: run.id, total: results.length, passed };
  }, "Evaluation suite completed");
}
