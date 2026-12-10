"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit } from "@/lib/services/audit";
import { computeSpendAnalytics } from "@/lib/services/analytics";
import { isAIConfigured } from "@/lib/env";
import { callChatWithTools, withAgentExecution } from "@/lib/ai/harness";
import type { Budget, ProcurementTransaction, PurchaseOrder, Supplier } from "@/lib/types";

const budgetSchema = z.object({
  name: z.string().trim().min(2).max(120),
  budget_type: z.enum(["monthly", "category", "project"]),
  category: z.string().trim().max(80).nullable().optional(),
  project: z.string().trim().max(80).nullable().optional(),
  period_start: z.string().min(10),
  period_end: z.string().min(10),
  amount: z.coerce.number().positive("Budget amount must be greater than zero"),
  alert_threshold_pct: z.coerce.number().min(1).max(100).default(80),
});

export async function createBudgetAction(input: z.infer<typeof budgetSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(budgetSchema, input);
    if (data.budget_type === "category" && !data.category) throw new Error("Category is required for a category budget");
    if (data.budget_type === "project" && !data.project) throw new Error("Project is required for a project budget");

    const row = unwrap(
      await ctx.supabase
        .from("budgets")
        .insert({
          organization_id: ctx.org.id,
          name: data.name,
          budget_type: data.budget_type,
          category: data.budget_type === "category" ? data.category : null,
          project: data.budget_type === "project" ? data.project : null,
          period_start: data.period_start,
          period_end: data.period_end,
          amount: data.amount,
          alert_threshold_pct: data.alert_threshold_pct,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create budget",
    );
    await audit(ctx, "budget.created", "budget", row.id, { name: data.name, amount: data.amount });
    revalidatePath("/spendiq");
    return row;
  }, "Budget created");
}

export async function deleteBudgetAction(id: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    unwrap(await ctx.supabase.from("budgets").delete().eq("id", id).eq("organization_id", ctx.org.id), "Delete budget");
    await audit(ctx, "budget.deleted", "budget", id);
    revalidatePath("/spendiq");
    return { id };
  }, "Budget deleted");
}

/** SpendIQ Natural Language Query backed strictly by the organization's real records. */
export async function askSpendIQAction(question: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const q = question.trim();
    if (q.length < 3) throw new Error("Enter a question about your procurement spend");

    const [{ data: tx }, { data: budgets }, { data: suppliers }, { data: pos }] = await Promise.all([
      ctx.supabase.from("procurement_transactions").select("*").eq("organization_id", ctx.org.id),
      ctx.supabase.from("budgets").select("*").eq("organization_id", ctx.org.id),
      ctx.supabase.from("suppliers").select("*").eq("organization_id", ctx.org.id),
      ctx.supabase.from("purchase_orders").select("*").eq("organization_id", ctx.org.id),
    ]);

    const analytics = computeSpendAnalytics({
      transactions: (tx ?? []) as ProcurementTransaction[],
      budgets: (budgets ?? []) as Budget[],
      suppliers: (suppliers ?? []) as Supplier[],
      purchaseOrders: (pos ?? []) as PurchaseOrder[],
    });

    const useAI = isAIConfigured();
    const { result } = await withAgentExecution(
      ctx,
      {
        agent: "spend_intelligence",
        task: "spendiq_nl_query",
        mode: useAI ? "ai" : "deterministic",
        inputSummary: q.slice(0, 120),
      },
      async (logger) => {
        if ((tx ?? []).length === 0) {
          return {
            answer: "There are no recorded procurement transactions in this organization yet. Place a purchase order to start analyzing spend.",
            mode: "deterministic" as const,
          };
        }

        if (useAI) {
          const { content } = await callChatWithTools(logger, {
            system: `You are Procuvia SpendIQ. Answer the user's question strictly using the organization's actual procurement analytics JSON below. Currency: ${ctx.org.currency}. Distinguish actual recorded figures from estimated potential savings. If data is insufficient, say so explicitly.\n\nAnalytics:\n${JSON.stringify(analytics).slice(0, 14000)}`,
            history: [{ role: "user", content: q }],
            tools: [],
            executeTool: async () => ({}),
            maxTurns: 1,
          });
          return { answer: content, mode: "ai" as const };
        }

        await logger.step("deterministic", "spendiq_rule_answer");
        const lq = q.toLowerCase();
        const cur = ctx.org.currency;
        if (lq.includes("category")) {
          const top = analytics.byCategory[0];
          return {
            answer: top
              ? `The highest-spend category is **${top.category}** at ${cur} ${top.spend.toLocaleString("en-IN")} (${top.sharePct}% of total spend). Top categories: ${analytics.byCategory.slice(0, 4).map((c) => `${c.category} (${cur} ${c.spend.toLocaleString("en-IN")})`).join(", ")}.`
              : "No category spend recorded yet.",
            mode: "deterministic" as const,
          };
        }
        if (lq.includes("supplier") || lq.includes("vendor")) {
          const top = analytics.bySupplier[0];
          return {
            answer: top
              ? `**${top.supplierName}** received the highest spend at ${cur} ${top.spend.toLocaleString("en-IN")} (${top.sharePct}% share across ${top.orders} POs).`
              : "No supplier spend recorded yet.",
            mode: "deterministic" as const,
          };
        }
        if (lq.includes("price") || lq.includes("increase")) {
          const rising = analytics.priceTrends.filter((p) => (p.changePct ?? 0) > 0);
          return {
            answer:
              rising.length > 0
                ? `Products with recorded unit price increases: ${rising.map((r) => `**${r.productName}** (+${r.changePct}%)`).join(", ")}.`
                : "No unit price increases were detected across multi-transaction products.",
            mode: "deterministic" as const,
          };
        }
        return {
          answer: `Total recorded procurement spend is **${cur} ${analytics.totalSpend.toLocaleString("en-IN")}** across ${analytics.totalOrders} active POs (average order value ${cur} ${analytics.avgOrderValue.toLocaleString("en-IN")}). Top category: **${analytics.byCategory[0]?.category ?? "—"}**. Top supplier: **${analytics.bySupplier[0]?.supplierName ?? "—"}**. ${analytics.insights.length > 0 ? `Key alert: ${analytics.insights[0].title}.` : ""}`,
          mode: "deterministic" as const,
        };
      },
    );

    return result;
  });
}
