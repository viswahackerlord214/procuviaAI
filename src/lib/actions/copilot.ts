"use server";

import { revalidatePath } from "next/cache";
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { isAIConfigured } from "@/lib/env";
import { callChatWithTools, withAgentExecution } from "@/lib/ai/harness";
import { computeSpendAnalytics, computeSupplierScorecards } from "@/lib/services/analytics";
import type { Budget, GoodsReceipt, ProcurementTransaction, PurchaseOrder, Supplier } from "@/lib/types";
import { toNumber } from "@/lib/utils";

const COPILOT_TOOLS: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_spend_summary",
      description: "Get the organization's total spend, monthly trend, category breakdown, supplier breakdown, budgets, and price increases.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_supplier_performance",
      description: "Get supplier scorecards including on-time delivery %, average delay, quality defect rate, and order counts.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_delayed_purchase_orders",
      description: "List purchase orders that are past their expected delivery date and not yet fully received or cancelled.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_invoice_discrepancies",
      description: "List invoices with open three-way matching discrepancies and disputed amounts.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_recent_quotations",
      description: "List recent quotation comparison sessions and their supplier quotations.",
      parameters: { type: "object", properties: {} },
    },
  },
];

export async function createConversationAction(title = "New conversation") {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const conv = unwrap(
      await ctx.supabase
        .from("ai_conversations")
        .insert({ organization_id: ctx.org.id, user_id: ctx.user.id, title })
        .select("*")
        .single(),
      "Create conversation",
    );
    revalidatePath("/copilot");
    return conv as { id: string; title: string; updated_at: string };
  });
}

export async function sendCopilotMessageAction(conversationId: string, content: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const text = content.trim();
    if (!text) throw new Error("Message cannot be empty");

    // Save user message
    unwrap(
      await ctx.supabase.from("ai_messages").insert({
        organization_id: ctx.org.id,
        conversation_id: conversationId,
        role: "user",
        content: text,
      }),
      "Save message",
    );

    // Update title if first message
    const { data: historyRows } = await ctx.supabase
      .from("ai_messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(16);

    if ((historyRows ?? []).length <= 1) {
      await ctx.supabase.from("ai_conversations").update({ title: text.slice(0, 60) }).eq("id", conversationId);
    }

    const executeTool = async (name: string) => {
      if (name === "get_spend_summary") {
        const [{ data: tx }, { data: budgets }, { data: suppliers }, { data: pos }] = await Promise.all([
          ctx.supabase.from("procurement_transactions").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("budgets").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("suppliers").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("purchase_orders").select("*").eq("organization_id", ctx.org.id),
        ]);
        return computeSpendAnalytics({
          transactions: (tx ?? []) as ProcurementTransaction[],
          budgets: (budgets ?? []) as Budget[],
          suppliers: (suppliers ?? []) as Supplier[],
          purchaseOrders: (pos ?? []) as PurchaseOrder[],
        });
      }
      if (name === "get_supplier_performance") {
        const [{ data: suppliers }, { data: pos }, { data: grns }, { data: poItems }] = await Promise.all([
          ctx.supabase.from("suppliers").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("purchase_orders").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("goods_receipts").select("*").eq("organization_id", ctx.org.id),
          ctx.supabase.from("purchase_order_items").select("purchase_order_id, received_qty, damaged_qty, rejected_qty").eq("organization_id", ctx.org.id),
        ]);
        return computeSupplierScorecards({
          suppliers: (suppliers ?? []) as Supplier[],
          purchaseOrders: (pos ?? []) as PurchaseOrder[],
          goodsReceipts: (grns ?? []) as GoodsReceipt[],
          poItems: poItems ?? [],
        });
      }
      if (name === "get_delayed_purchase_orders") {
        const today = new Date().toISOString().slice(0, 10);
        const { data } = await ctx.supabase
          .from("purchase_orders")
          .select("id, po_number, status, expected_delivery_date, total_amount, supplier:suppliers(name)")
          .eq("organization_id", ctx.org.id)
          .in("status", ["ordered", "partially_received"])
          .lt("expected_delivery_date", today);
        return data ?? [];
      }
      if (name === "get_invoice_discrepancies") {
        const { data } = await ctx.supabase
          .from("invoices")
          .select("id, invoice_number, status, disputed_amount, total_amount, supplier:suppliers(name), discrepancies:invoice_discrepancies(type, description, disputed_amount, status)")
          .eq("organization_id", ctx.org.id)
          .eq("match_status", "discrepancy")
          .limit(20);
        return data ?? [];
      }
      if (name === "get_recent_quotations") {
        const [{ data: sessions }, { data: quotes }] = await Promise.all([
          ctx.supabase
            .from("comparison_sessions")
            .select("id, title, status")
            .eq("organization_id", ctx.org.id)
            .order("created_at", { ascending: false })
            .limit(5),
          ctx.supabase
            .from("quotations")
            .select("id, session_id, supplier_name_raw, total_amount, delivery_days, payment_terms, status")
            .eq("organization_id", ctx.org.id),
        ]);
        return (sessions ?? []).map((s: { id: string; title: string; status: string }) => ({
          ...s,
          quotations: (quotes ?? []).filter((q: { session_id: string | null }) => q.session_id === s.id),
        }));
      }
      return { error: `Unknown tool: ${name}` };
    };

    const useAI = isAIConfigured();
    const { executionId, result } = await withAgentExecution(
      ctx,
      {
        agent: "copilot",
        task: "copilot_chat",
        mode: useAI ? "ai" : "deterministic",
        inputRef: { conversation_id: conversationId },
        inputSummary: text.slice(0, 120),
      },
      async (logger) => {
        if (useAI) {
          const history = (historyRows ?? [])
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
          return callChatWithTools(logger, {
            system: `You are Procuvia AI Procurement Copilot for organization "${ctx.org.name}" (currency: ${ctx.org.currency}). Always call the provided tools to inspect live organization records before answering. Cite exact PO numbers, invoice numbers, supplier names, and amounts. Never fabricate data. If the user asks to perform a write operation (like creating a PO or approving an invoice), explain that you require explicit confirmation in the UI.`,
            history,
            tools: COPILOT_TOOLS,
            executeTool,
          });
        }

        // Deterministic tool-backed fallback when no AI key is configured
        await logger.step("deterministic", "copilot_rule_router");
        const lq = text.toLowerCase();
        const cur = ctx.org.currency;
        if (lq.includes("discrepanc") || lq.includes("invoice")) {
          const invs = (await executeTool("get_invoice_discrepancies")) as { invoice_number: string; disputed_amount: unknown; discrepancies: { description: string }[] }[];
          const msg =
            invs.length === 0
              ? "No invoices with three-way matching discrepancies were found."
              : `Found **${invs.length} invoice(s)** with discrepancies:\n` +
                invs
                  .map(
                    (i) =>
                      `- **${i.invoice_number}** (Disputed: ${cur} ${(toNumber(i.disputed_amount) ?? 0).toLocaleString("en-IN")}): ${i.discrepancies.map((d) => d.description).join("; ")}`,
                  )
                  .join("\n");
          return { content: `${msg}\n\n_(Rule-based response — configure an AI key in .env.local for full natural-language synthesis.)_`, toolTrace: [{ name: "get_invoice_discrepancies", args: {}, resultSummary: `${invs.length} invoices` }] };
        }
        if (lq.includes("delay") || lq.includes("late") || lq.includes("po")) {
          const delayed = (await executeTool("get_delayed_purchase_orders")) as { po_number: string; expected_delivery_date: string; status: string }[];
          const msg =
            delayed.length === 0
              ? "No delayed purchase orders found past their expected delivery date."
              : `Found **${delayed.length} delayed PO(s)**:\n` +
                delayed.map((p) => `- **${p.po_number}** (${p.status}) — expected ${p.expected_delivery_date}`).join("\n");
          return { content: `${msg}\n\n_(Rule-based response.)_`, toolTrace: [{ name: "get_delayed_purchase_orders", args: {}, resultSummary: `${delayed.length} POs` }] };
        }
        if (lq.includes("supplier") || lq.includes("delivery record") || lq.includes("performance")) {
          const cards = (await executeTool("get_supplier_performance")) as { supplierName: string; onTimePct: number | null; overallScore: number | null; totalOrders: number }[];
          const ranked = [...cards].sort((a, b) => (b.overallScore ?? -1) - (a.overallScore ?? -1));
          const msg =
            ranked.length === 0
              ? "No suppliers recorded yet."
              : `**Supplier Performance Summary:**\n` +
                ranked
                  .map(
                    (c) =>
                      `- **${c.supplierName}**: Score ${c.overallScore != null ? `${c.overallScore}/100` : "Insufficient data"} · On-time ${c.onTimePct != null ? `${c.onTimePct}%` : "—"} (${c.totalOrders} POs)`,
                  )
                  .join("\n");
          return { content: `${msg}\n\n_(Rule-based response.)_`, toolTrace: [{ name: "get_supplier_performance", args: {}, resultSummary: `${cards.length} suppliers` }] };
        }
        if (lq.includes("quote") || lq.includes("quotation") || lq.includes("steel")) {
          const sessions = (await executeTool("get_recent_quotations")) as { title: string; status: string; quotations: { supplier_name_raw: string; total_amount: unknown; delivery_days: number | null }[] }[];
          const msg =
            sessions.length === 0
              ? "No quotation comparison sessions found."
              : sessions
                  .map(
                    (s) =>
                      `**${s.title}** (${s.status}):\n` +
                      s.quotations
                        .map((q) => `  - ${q.supplier_name_raw}: ${cur} ${(toNumber(q.total_amount) ?? 0).toLocaleString("en-IN")}${q.delivery_days != null ? ` (${q.delivery_days}d delivery)` : ""}`)
                        .join("\n"),
                  )
                  .join("\n\n");
          return { content: `${msg}\n\n_(Rule-based response.)_`, toolTrace: [{ name: "get_recent_quotations", args: {}, resultSummary: `${sessions.length} sessions` }] };
        }

        const spend = (await executeTool("get_spend_summary")) as ReturnType<typeof computeSpendAnalytics>;
        const msg = `**Procurement Summary for ${ctx.org.name}:**\n- Total Spend: **${cur} ${spend.totalSpend.toLocaleString("en-IN")}** across ${spend.totalOrders} active POs\n- Top Category: **${spend.byCategory[0]?.category ?? "—"}**\n- Top Supplier: **${spend.bySupplier[0]?.supplierName ?? "—"}**\n${spend.insights.length > 0 ? `- Top Insight: ${spend.insights[0].title}` : ""}`;
        return { content: `${msg}\n\n_(Rule-based response.)_`, toolTrace: [{ name: "get_spend_summary", args: {}, resultSummary: `Total ${spend.totalSpend}` }] };
      },
    );

    const saved = unwrap(
      await ctx.supabase
        .from("ai_messages")
        .insert({
          organization_id: ctx.org.id,
          conversation_id: conversationId,
          role: "assistant",
          content: result.content,
          tool_calls: result.toolTrace,
          execution_id: executionId === "unlogged" ? null : executionId,
        })
        .select("*")
        .single(),
      "Save assistant message",
    );

    revalidatePath("/copilot");
    return saved;
  });
}
