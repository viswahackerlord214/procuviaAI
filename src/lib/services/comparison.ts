import { z } from "zod";
import type { OrgContext } from "@/lib/auth/context";
import { isAIConfigured } from "@/lib/env";
import { callStructuredJSON, withAgentExecution } from "@/lib/ai/harness";
import type { CriteriaWeights, Quotation, QuotationItem } from "@/lib/types";
import { toNumber } from "@/lib/utils";
import { round2 } from "./finance";

export const DEFAULT_WEIGHTS: CriteriaWeights = {
  cost: 40,
  specs: 15,
  delivery: 15,
  warranty: 10,
  payment: 10,
  history: 10,
};

export interface NormalizedProductInfo {
  canonicalKey: string;
  baseCategory: string;
  dimensions: string[];
  grade: string | null;
  tokens: string[];
}

const SYNONYM_MAP: Record<string, string> = {
  "tmt": "steel_rebar",
  "rebar": "steel_rebar",
  "reinforcement": "steel_rebar",
  "bar": "rod",
  "bars": "rod",
  "rods": "rod",
  "opc": "cement",
  "ppc": "cement",
  "portland": "cement",
  "river": "sand",
  "m-sand": "sand",
  "msand": "sand",
};

/**
 * Deterministic product normalizer:
 * Extracts dimensions (e.g. 12mm, 50kg), grade (e.g. Fe500D, Grade 53),
 * and canonical tokens so equivalent products can be grouped while
 * highlighting specification differences.
 */
export function normalizeProductName(name: string, description?: string | null): NormalizedProductInfo {
  const combined = `${name} ${description ?? ""}`.toLowerCase();
  const dimensions = Array.from(combined.matchAll(/\b(\d+(?:\.\d+)?)\s*(mm|cm|m|kg|g|ton|mt|ltr|l|inch|in)\b/gi)).map(
    (m) => `${m[1]}${m[2].toLowerCase()}`,
  );
  const gradeMatch = combined.match(/\b(fe\s*\d+[a-z]?|grade\s*\d+|is\s*\d+)\b/i);
  const grade = gradeMatch ? gradeMatch[1].replace(/\s+/g, "").toUpperCase() : null;

  const rawTokens = combined
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !/^\d+(mm|kg|cm|m|g|mt)$/.test(t));

  const mapped = rawTokens.map((t) => SYNONYM_MAP[t] ?? t);
  const uniqueTokens = Array.from(new Set(mapped)).sort();

  const baseCategory = uniqueTokens.includes("steel_rebar") || (uniqueTokens.includes("steel") && uniqueTokens.includes("rod"))
    ? "steel_rebar"
    : uniqueTokens.includes("cement")
      ? "cement"
      : uniqueTokens.includes("sand")
        ? "sand"
        : uniqueTokens.slice(0, 2).join("_") || "general";

  const canonicalKey = `${baseCategory}${dimensions.length ? `_${dimensions[0]}` : ""}`;
  return { canonicalKey, baseCategory, dimensions, grade, tokens: uniqueTokens };
}

export interface ProductMatchGroup {
  canonicalKey: string;
  displayName: string;
  items: {
    quotationId: string;
    supplierName: string;
    productName: string;
    quantity: number | null;
    unit: string | null;
    unitPrice: number | null;
    dimensions: string[];
    grade: string | null;
  }[];
  specMismatch: boolean;
  mismatchReason: string | null;
}

export function groupNormalizedProducts(
  quotations: (Quotation & { items: QuotationItem[]; supplier_name?: string })[],
): ProductMatchGroup[] {
  const groups = new Map<string, ProductMatchGroup>();

  for (const q of quotations) {
    const supplierName = q.supplier_name || q.supplier_name_raw || "Unknown Supplier";
    for (const item of q.items) {
      const info = normalizeProductName(item.product_name, item.description);
      let grp = groups.get(info.canonicalKey);
      if (!grp) {
        grp = {
          canonicalKey: info.canonicalKey,
          displayName: item.product_name,
          items: [],
          specMismatch: false,
          mismatchReason: null,
        };
        groups.set(info.canonicalKey, grp);
      }
      grp.items.push({
        quotationId: q.id,
        supplierName,
        productName: item.product_name,
        quantity: toNumber(item.quantity),
        unit: item.unit,
        unitPrice: toNumber(item.unit_price),
        dimensions: info.dimensions,
        grade: info.grade,
      });
    }
  }

  for (const grp of groups.values()) {
    const grades = new Set(grp.items.map((i) => i.grade).filter(Boolean));
    const units = new Set(grp.items.map((i) => i.unit?.toLowerCase()).filter(Boolean));
    const reasons: string[] = [];
    if (grades.size > 1) reasons.push(`Different grades specified (${Array.from(grades).join(" vs ")})`);
    if (units.size > 1) reasons.push(`Different units (${Array.from(units).join(" vs ")})`);
    if (reasons.length > 0) {
      grp.specMismatch = true;
      grp.mismatchReason = reasons.join("; ");
    }
  }

  return Array.from(groups.values());
}

export interface SupplierScoreBreakdown {
  quotationId: string;
  supplierId: string | null;
  supplierName: string;
  totalLandedCost: number;
  deliveryDays: number | null;
  warrantyMonths: number | null;
  paymentDays: number | null;
  historyScore: number | null;
  missingFields: string[];
  scores: {
    cost: number;
    specs: number;
    delivery: number;
    warranty: number;
    payment: number;
    history: number;
    weightedTotal: number;
  };
}

/** Deterministic weighted scoring across all quotations in a session. */
export function scoreQuotations(
  quotations: (Quotation & { items: QuotationItem[]; supplier_name?: string; supplier_history_score?: number | null })[],
  weights: CriteriaWeights = DEFAULT_WEIGHTS,
): SupplierScoreBreakdown[] {
  if (quotations.length === 0) return [];

  const totalWeight = Object.values(weights).reduce((s, v) => s + v, 0) || 100;
  const costs = quotations.map((q) => toNumber(q.total_amount) ?? 0).filter((c) => c > 0);
  const minCost = costs.length ? Math.min(...costs) : 0;
  const maxCost = costs.length ? Math.max(...costs) : 0;

  const days = quotations.map((q) => q.delivery_days).filter((d): d is number => d !== null && d >= 0);
  const minDays = days.length ? Math.min(...days) : 0;
  const maxDays = days.length ? Math.max(...days) : 0;

  const warranties = quotations.map((q) => q.warranty_months).filter((w): w is number => w !== null && w >= 0);
  const maxWarranty = warranties.length ? Math.max(...warranties) : 0;

  const payDays = quotations.map((q) => q.payment_days).filter((p): p is number => p !== null && p >= 0);
  const maxPay = payDays.length ? Math.max(...payDays) : 0;

  return quotations
    .map((q) => {
      const totalLandedCost = toNumber(q.total_amount) ?? 0;
      const missingFields: string[] = [];
      if (!q.delivery_days && !q.delivery_timeline) missingFields.push("delivery_timeline");
      if (!q.warranty && q.warranty_months == null) missingFields.push("warranty");
      if (!q.payment_terms && q.payment_days == null) missingFields.push("payment_terms");
      if (q.items.length === 0) missingFields.push("items");

      // Cost score: 100 for lowest landed cost, scaled down linearly
      const costScore =
        totalLandedCost <= 0
          ? 0
          : maxCost === minCost
            ? 100
            : round2(Math.max(20, 100 - ((totalLandedCost - minCost) / (maxCost - minCost)) * 60));

      // Delivery score: faster is better
      const deliveryScore =
        q.delivery_days == null
          ? 50
          : maxDays === minDays
            ? 100
            : round2(Math.max(25, 100 - ((q.delivery_days - minDays) / (maxDays - minDays)) * 65));

      // Warranty score: longer is better
      const warrantyScore =
        q.warranty_months == null ? 50 : maxWarranty === 0 ? 75 : round2(40 + (q.warranty_months / maxWarranty) * 60);

      // Payment terms: longer credit period is better
      const paymentScore =
        q.payment_days == null ? 55 : maxPay === 0 ? 70 : round2(40 + (q.payment_days / maxPay) * 60);

      // Specs completeness
      const specsScore = Math.max(40, 100 - missingFields.length * 15);

      // Historical performance (neutral 65 if no observations yet)
      const historyScore = q.supplier_history_score ?? 65;

      const weightedTotal = round2(
        (costScore * weights.cost +
          specsScore * weights.specs +
          deliveryScore * weights.delivery +
          warrantyScore * weights.warranty +
          paymentScore * weights.payment +
          historyScore * weights.history) /
          totalWeight,
      );

      return {
        quotationId: q.id,
        supplierId: q.supplier_id,
        supplierName: q.supplier_name || q.supplier_name_raw || "Unknown Supplier",
        totalLandedCost,
        deliveryDays: q.delivery_days,
        warrantyMonths: q.warranty_months,
        paymentDays: q.payment_days,
        historyScore: q.supplier_history_score ?? null,
        missingFields,
        scores: {
          cost: costScore,
          specs: specsScore,
          delivery: deliveryScore,
          warranty: warrantyScore,
          payment: paymentScore,
          history: historyScore,
          weightedTotal,
        },
      };
    })
    .sort((a, b) => b.scores.weightedTotal - a.scores.weightedTotal);
}

const aiRecommendationSchema = z.object({
  recommended_quotation_id: z.string(),
  summary: z.string(),
  explanation: z.string(),
  advantages: z.array(z.string()).min(1).max(6),
  disadvantages: z.array(z.string()).max(6),
  risks: z.array(z.string()).max(6),
  evidence: z.array(z.object({ quote_ref: z.string(), claim: z.string() })).max(8),
});

/** Recommendation Agent: combines deterministic scoring with optional AI synthesis. */
export async function generateComparisonRecommendation(
  ctx: OrgContext,
  opts: {
    sessionId: string;
    sessionTitle: string;
    quotations: (Quotation & { items: QuotationItem[]; supplier_name?: string; supplier_history_score?: number | null })[];
    weights: CriteriaWeights;
  },
) {
  const productMatches = groupNormalizedProducts(opts.quotations);
  const scores = scoreQuotations(opts.quotations, opts.weights);
  const top = scores[0];
  const cheapest = [...scores].sort((a, b) => a.totalLandedCost - b.totalLandedCost)[0];
  const useAI = isAIConfigured() && scores.length > 0;

  const { executionId, result } = await withAgentExecution(
    ctx,
    {
      agent: "recommendation",
      task: "recommend_supplier",
      mode: useAI ? "ai" : "deterministic",
      inputRef: { session_id: opts.sessionId, quotation_count: opts.quotations.length },
      inputSummary: `Evaluate ${opts.quotations.length} quotations for "${opts.sessionTitle}"`,
    },
    async (logger) => {
      await logger.step("deterministic", "weighted_scoring", {
        output: { top_supplier: top?.supplierName, top_score: top?.scores.weightedTotal },
      });

      if (useAI && top) {
        try {
          const payload = {
            session: opts.sessionTitle,
            currency: ctx.org.currency,
            weights: opts.weights,
            scored_suppliers: scores,
            product_matches: productMatches,
          };
          const aiOut = await callStructuredJSON(logger, {
            system:
              "You are Procuvia's Supplier Recommendation Agent. Evaluate the pre-computed deterministic scores and quotation facts. Do NOT always pick the cheapest supplier if delivery, warranty, payment terms, or supplier history outweigh a small price gap. Cite exact quotation IDs/numbers in evidence. Never invent numbers not present in the input.",
            user: `Produce a structured supplier recommendation JSON matching:
{
  "recommended_quotation_id": string,
  "summary": string,
  "explanation": string,
  "advantages": string[],
  "disadvantages": string[],
  "risks": string[],
  "evidence": [{ "quote_ref": string, "claim": string }]
}
Input data:\n${JSON.stringify(payload, null, 2)}`,
            schema: aiRecommendationSchema,
          });
          return { ...aiOut, generated_by: "ai" as const };
        } catch {
          // Fall back cleanly to deterministic recommendation if AI call fails
          await logger.step("deterministic", "fallback_recommendation");
        }
      }

      if (!top) {
        return {
          recommended_quotation_id: "",
          summary: "No quotations available to evaluate.",
          explanation: "Add at least one quotation with line items to generate a recommendation.",
          advantages: [],
          disadvantages: [],
          risks: [],
          evidence: [],
          generated_by: "deterministic" as const,
        };
      }

      const runnerUp = scores[1];
      const costDiff = cheapest && cheapest.quotationId !== top.quotationId ? round2(top.totalLandedCost - cheapest.totalLandedCost) : 0;
      const advantages: string[] = [
        `Highest weighted score (${top.scores.weightedTotal}/100) under current criteria weights.`,
        top.quotationId === cheapest?.quotationId
          ? `Lowest total landed cost at ${ctx.org.currency} ${top.totalLandedCost.toLocaleString("en-IN")}.`
          : `Strong overall value despite costing ${ctx.org.currency} ${costDiff.toLocaleString("en-IN")} more than ${cheapest?.supplierName}.`,
      ];
      if (top.deliveryDays != null) advantages.push(`Delivery timeline of ${top.deliveryDays} days (score ${top.scores.delivery}/100).`);
      if (top.historyScore != null) advantages.push(`Historical supplier performance score of ${top.historyScore}/100.`);

      const disadvantages: string[] = [];
      if (costDiff > 0) disadvantages.push(`Higher landed cost than ${cheapest?.supplierName} by ${ctx.org.currency} ${costDiff.toLocaleString("en-IN")}.`);
      if (top.missingFields.length > 0) disadvantages.push(`Missing quotation fields: ${top.missingFields.join(", ")}.`);

      const risks: string[] = [];
      for (const pm of productMatches) {
        if (pm.specMismatch) risks.push(`Specification variance on "${pm.displayName}": ${pm.mismatchReason}.`);
      }
      if (top.historyScore == null) risks.push("No prior historical delivery records for this supplier in your workspace.");

      const evidence = scores.map((s) => ({
        quote_ref: s.supplierName,
        claim: `Landed cost ${ctx.org.currency} ${s.totalLandedCost.toLocaleString("en-IN")}, weighted score ${s.scores.weightedTotal}/100${s.deliveryDays != null ? `, delivery ${s.deliveryDays}d` : ""}`,
      }));

      return {
        recommended_quotation_id: top.quotationId,
        summary: `Recommended: ${top.supplierName} (Weighted Score ${top.scores.weightedTotal}/100)`,
        explanation: runnerUp
          ? `${top.supplierName} ranks #1 with a weighted score of ${top.scores.weightedTotal}/100, ahead of ${runnerUp.supplierName} (${runnerUp.scores.weightedTotal}/100). The evaluation balances landed cost (${opts.weights.cost}%), specifications (${opts.weights.specs}%), delivery (${opts.weights.delivery}%), warranty (${opts.weights.warranty}%), payment terms (${opts.weights.payment}%), and supplier history (${opts.weights.history}%).`
          : `${top.supplierName} is the sole evaluated quotation with a weighted score of ${top.scores.weightedTotal}/100.`,
        advantages,
        disadvantages,
        risks,
        evidence,
        generated_by: "deterministic" as const,
      };
    },
  );

  const recQuote = opts.quotations.find((q) => q.id === result.recommended_quotation_id) ?? opts.quotations.find((q) => q.id === top?.quotationId);

  return {
    executionId,
    productMatches,
    scores,
    recommendedQuotationId: recQuote?.id ?? null,
    recommendedSupplierId: recQuote?.supplier_id ?? null,
    summary: result.summary,
    explanation: result.explanation,
    advantages: result.advantages,
    disadvantages: result.disadvantages,
    risks: result.risks,
    evidence: result.evidence,
    generatedBy: result.generated_by,
  };
}
