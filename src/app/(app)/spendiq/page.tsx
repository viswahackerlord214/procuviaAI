import { requireOrgPage } from "@/lib/auth/context";
import { computeSpendAnalytics } from "@/lib/services/analytics";
import type { Budget, ProcurementTransaction, PurchaseOrder, Supplier } from "@/lib/types";
import { SpendIQClient } from "./spendiq-client";

export default async function SpendIQPage() {
  const ctx = await requireOrgPage();

  const [{ data: transactions }, { data: budgets }, { data: suppliers }, { data: pos }] = await Promise.all([
    ctx.supabase
      .from("procurement_transactions")
      .select("id, organization_id, supplier_id, purchase_order_id, product_name, category, project, quantity, unit, unit_price, net_amount, tax_amount, total_amount, transaction_date, source, is_demo")
      .eq("organization_id", ctx.org.id)
      .order("transaction_date"),
    ctx.supabase.from("budgets").select("*").eq("organization_id", ctx.org.id).order("period_start", { ascending: false }),
    ctx.supabase.from("suppliers").select("id, name").eq("organization_id", ctx.org.id),
    ctx.supabase.from("purchase_orders").select("id, status, total_amount").eq("organization_id", ctx.org.id),
  ]);

  const analytics = computeSpendAnalytics({
    transactions: (transactions ?? []) as ProcurementTransaction[],
    budgets: (budgets ?? []) as Budget[],
    suppliers: (suppliers ?? []) as Supplier[],
    purchaseOrders: (pos ?? []) as PurchaseOrder[],
  });

  return <SpendIQClient analytics={analytics} currency={ctx.org.currency} canWrite={ctx.canWrite} />;
}
