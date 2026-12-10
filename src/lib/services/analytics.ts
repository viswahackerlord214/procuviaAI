import type { Budget, GoodsReceipt, ProcurementTransaction, PurchaseOrder, Supplier } from "@/lib/types";
import { toNumber } from "@/lib/utils";
import { round2 } from "./finance";

export interface SpendAnalyticsSummary {
  totalSpend: number;
  monthlySpend: number;
  previousMonthSpend: number;
  momChangePct: number | null;
  yearlySpend: number;
  totalOrders: number;
  avgOrderValue: number;
  monthlyTrend: { month: string; spend: number; count: number }[];
  byCategory: { category: string; spend: number; sharePct: number }[];
  bySupplier: { supplierId: string | null; supplierName: string; spend: number; sharePct: number; orders: number }[];
  priceTrends: { productName: string; points: { date: string; unitPrice: number; supplierName: string }[]; changePct: number | null }[];
  budgetUtilization: {
    id: string;
    name: string;
    budget_type: Budget["budget_type"];
    category: string | null;
    project: string | null;
    period_start: string;
    period_end: string;
    budgetAmount: number;
    actualSpend: number;
    utilizationPct: number;
    alertThresholdPct: number;
    status: "ok" | "warning" | "overrun";
  }[];
  insights: {
    kind: "price_increase" | "concentration" | "budget_overrun" | "repeated_purchase";
    severity: "info" | "warning" | "high";
    title: string;
    evidence: string;
    estimatedSavingsNote?: string;
  }[];
}

export function computeSpendAnalytics(input: {
  transactions: ProcurementTransaction[];
  budgets: Budget[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
}): SpendAnalyticsSummary {
  const { transactions, budgets, suppliers, purchaseOrders } = input;
  const supMap = new Map(suppliers.map((s) => [s.id, s.name]));

  const now = new Date();
  const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
  const thisYear = String(now.getFullYear());

  let totalSpend = 0;
  let monthlySpend = 0;
  let previousMonthSpend = 0;
  let yearlySpend = 0;

  const monthMap = new Map<string, { spend: number; count: number }>();
  const catMap = new Map<string, number>();
  const supSpendMap = new Map<string, { supplierId: string | null; supplierName: string; spend: number; orders: Set<string> }>();
  const prodPriceMap = new Map<string, { date: string; unitPrice: number; supplierName: string }[]>();

  for (const tx of transactions) {
    const amt = toNumber(tx.total_amount) ?? 0;
    totalSpend += amt;
    const monthKey = (tx.transaction_date || "").slice(0, 7);
    if (monthKey === thisMonthKey) monthlySpend += amt;
    if (monthKey === prevMonthKey) previousMonthSpend += amt;
    if ((tx.transaction_date || "").startsWith(thisYear)) yearlySpend += amt;

    if (monthKey) {
      const m = monthMap.get(monthKey) ?? { spend: 0, count: 0 };
      m.spend = round2(m.spend + amt);
      m.count += 1;
      monthMap.set(monthKey, m);
    }

    const cat = tx.category || "Uncategorized";
    catMap.set(cat, round2((catMap.get(cat) ?? 0) + amt));

    const sid = tx.supplier_id ?? "unknown";
    const sName = tx.supplier_id ? supMap.get(tx.supplier_id) ?? "Unknown Supplier" : "Unassigned";
    const sEntry = supSpendMap.get(sid) ?? { supplierId: tx.supplier_id, supplierName: sName, spend: 0, orders: new Set<string>() };
    sEntry.spend = round2(sEntry.spend + amt);
    if (tx.purchase_order_id) sEntry.orders.add(tx.purchase_order_id);
    supSpendMap.set(sid, sEntry);

    const up = toNumber(tx.unit_price) ?? 0;
    if (up > 0 && tx.product_name && !/delivery|other charges/i.test(tx.product_name)) {
      const pts = prodPriceMap.get(tx.product_name) ?? [];
      pts.push({ date: tx.transaction_date, unitPrice: up, supplierName: sName });
      prodPriceMap.set(tx.product_name, pts);
    }
  }

  totalSpend = round2(totalSpend);
  monthlySpend = round2(monthlySpend);
  previousMonthSpend = round2(previousMonthSpend);
  yearlySpend = round2(yearlySpend);

  const activePOs = purchaseOrders.filter((p) => p.status !== "cancelled");
  const totalOrders = activePOs.length;
  const avgOrderValue = totalOrders > 0 ? round2(activePOs.reduce((s, p) => s + (toNumber(p.total_amount) ?? 0), 0) / totalOrders) : 0;

  const momChangePct =
    previousMonthSpend > 0 ? round2(((monthlySpend - previousMonthSpend) / previousMonthSpend) * 100) : null;

  const monthlyTrend = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, spend: v.spend, count: v.count }));

  const byCategory = Array.from(catMap.entries())
    .map(([category, spend]) => ({
      category,
      spend,
      sharePct: totalSpend > 0 ? round2((spend / totalSpend) * 100) : 0,
    }))
    .sort((a, b) => b.spend - a.spend);

  const bySupplier = Array.from(supSpendMap.values())
    .map((s) => ({
      supplierId: s.supplierId,
      supplierName: s.supplierName,
      spend: s.spend,
      sharePct: totalSpend > 0 ? round2((s.spend / totalSpend) * 100) : 0,
      orders: s.orders.size,
    }))
    .sort((a, b) => b.spend - a.spend);

  const priceTrends = Array.from(prodPriceMap.entries())
    .map(([productName, pts]) => {
      const sorted = [...pts].sort((a, b) => a.date.localeCompare(b.date));
      const first = sorted[0]?.unitPrice ?? 0;
      const last = sorted[sorted.length - 1]?.unitPrice ?? 0;
      const changePct = sorted.length >= 2 && first > 0 ? round2(((last - first) / first) * 100) : null;
      return { productName, points: sorted, changePct };
    })
    .filter((p) => p.points.length >= 1)
    .sort((a, b) => (b.changePct ?? -999) - (a.changePct ?? -999));

  const budgetUtilization = budgets.map((b) => {
    const budgetAmount = toNumber(b.amount) ?? 0;
    const threshold = toNumber(b.alert_threshold_pct) ?? 80;
    const actualSpend = round2(
      transactions
        .filter((tx) => {
          if (tx.transaction_date < b.period_start || tx.transaction_date > b.period_end) return false;
          if (b.budget_type === "category" && tx.category !== b.category) return false;
          if (b.budget_type === "project" && tx.project !== b.project) return false;
          return true;
        })
        .reduce((s, tx) => s + (toNumber(tx.total_amount) ?? 0), 0),
    );
    const utilizationPct = budgetAmount > 0 ? round2((actualSpend / budgetAmount) * 100) : 0;
    const status: "ok" | "warning" | "overrun" =
      utilizationPct > 100 ? "overrun" : utilizationPct >= threshold ? "warning" : "ok";
    return {
      id: b.id,
      name: b.name,
      budget_type: b.budget_type,
      category: b.category,
      project: b.project,
      period_start: b.period_start,
      period_end: b.period_end,
      budgetAmount,
      actualSpend,
      utilizationPct,
      alertThresholdPct: threshold,
      status,
    };
  });

  // Deterministic evidence-based insights
  const insights: SpendAnalyticsSummary["insights"] = [];

  for (const pt of priceTrends) {
    if (pt.changePct !== null && pt.changePct >= 5) {
      const first = pt.points[0];
      const last = pt.points[pt.points.length - 1];
      insights.push({
        kind: "price_increase",
        severity: pt.changePct >= 12 ? "high" : "warning",
        title: `${pt.productName} unit price rose ${pt.changePct}%`,
        evidence: `Increased from ${first.unitPrice.toLocaleString("en-IN")} (${first.date}) to ${last.unitPrice.toLocaleString("en-IN")} (${last.date}) across ${pt.points.length} recorded transactions.`,
        estimatedSavingsNote: "Estimated potential saving: re-bid this item in Quote Intelligence to benchmark current market rates.",
      });
    }
  }

  const topSup = bySupplier[0];
  if (topSup && topSup.sharePct >= 50 && bySupplier.length > 1) {
    insights.push({
      kind: "concentration",
      severity: topSup.sharePct >= 70 ? "high" : "warning",
      title: `High spend concentration with ${topSup.supplierName} (${topSup.sharePct}%)`,
      evidence: `${topSup.supplierName} accounts for ${topSup.sharePct}% of total recorded procurement spend across ${topSup.orders} POs.`,
    });
  }

  for (const bu of budgetUtilization) {
    if (bu.status === "overrun" || bu.status === "warning") {
      insights.push({
        kind: "budget_overrun",
        severity: bu.status === "overrun" ? "high" : "warning",
        title: `Budget "${bu.name}" is at ${bu.utilizationPct}% utilization`,
        evidence: `Spent ${bu.actualSpend.toLocaleString("en-IN")} of ${bu.budgetAmount.toLocaleString("en-IN")} (${bu.period_start} to ${bu.period_end}).`,
      });
    }
  }

  return {
    totalSpend,
    monthlySpend,
    previousMonthSpend,
    momChangePct,
    yearlySpend,
    totalOrders,
    avgOrderValue,
    monthlyTrend,
    byCategory,
    bySupplier,
    priceTrends,
    budgetUtilization,
    insights,
  };
}

export interface SupplierScorecard {
  supplierId: string;
  supplierName: string;
  totalOrders: number;
  deliveredOrders: number;
  onTimeDeliveries: number;
  lateDeliveries: number;
  onTimePct: number | null;
  avgDelayDays: number | null;
  totalValue: number;
  receivedQty: number;
  defectiveQty: number;
  qualityIssueRate: number | null;
  overallScore: number | null; // null when insufficient observations
  observations: number;
  risks: string[];
}

/**
 * Deterministic Supplier Performance & Scorecard calculation.
 * Never fabricates a score without supporting transaction data.
 */
export function computeSupplierScorecards(input: {
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  poItems: { purchase_order_id: string; received_qty: unknown; damaged_qty: unknown; rejected_qty: unknown }[];
}): SupplierScorecard[] {
  const { suppliers, purchaseOrders, goodsReceipts, poItems } = input;

  const grnByPo = new Map<string, GoodsReceipt[]>();
  for (const g of goodsReceipts) {
    if (g.status !== "recorded") continue;
    const arr = grnByPo.get(g.purchase_order_id) ?? [];
    arr.push(g);
    grnByPo.set(g.purchase_order_id, arr);
  }

  const itemsByPo = new Map<string, { received: number; defective: number }>();
  for (const item of poItems) {
    const cur = itemsByPo.get(item.purchase_order_id) ?? { received: 0, defective: 0 };
    cur.received += toNumber(item.received_qty) ?? 0;
    cur.defective += (toNumber(item.damaged_qty) ?? 0) + (toNumber(item.rejected_qty) ?? 0);
    itemsByPo.set(item.purchase_order_id, cur);
  }

  return suppliers.map((s) => {
    const pos = purchaseOrders.filter((p) => p.supplier_id === s.id && p.status !== "cancelled");
    const totalOrders = pos.length;
    const totalValue = round2(pos.reduce((sum, p) => sum + (toNumber(p.total_amount) ?? 0), 0));

    let deliveredOrders = 0;
    let onTimeDeliveries = 0;
    let lateDeliveries = 0;
    let delaySum = 0;
    let receivedQty = 0;
    let defectiveQty = 0;

    for (const po of pos) {
      const stats = itemsByPo.get(po.id);
      if (stats) {
        receivedQty += stats.received;
        defectiveQty += stats.defective;
      }
      const grns = grnByPo.get(po.id) ?? [];
      if (grns.length > 0 && po.expected_delivery_date) {
        deliveredOrders += 1;
        const latestGrnDate = grns.map((g) => g.receipt_date).sort().pop()!;
        const expectedMs = new Date(`${po.expected_delivery_date}T00:00:00Z`).getTime();
        const actualMs = new Date(`${latestGrnDate}T00:00:00Z`).getTime();
        const delayDays = Math.round((actualMs - expectedMs) / 86400000);
        if (delayDays <= 0) {
          onTimeDeliveries += 1;
        } else {
          lateDeliveries += 1;
          delaySum += delayDays;
        }
      }
    }

    const onTimePct = deliveredOrders > 0 ? round2((onTimeDeliveries / deliveredOrders) * 100) : null;
    const avgDelayDays = lateDeliveries > 0 ? round2(delaySum / lateDeliveries) : deliveredOrders > 0 ? 0 : null;
    const qualityIssueRate = receivedQty > 0 ? round2((defectiveQty / receivedQty) * 100) : null;

    const observations = deliveredOrders + (receivedQty > 0 ? 1 : 0);
    let overallScore: number | null = null;
    if (deliveredOrders > 0 || receivedQty > 0) {
      const deliveryComponent = onTimePct ?? 75;
      const qualityComponent = qualityIssueRate != null ? Math.max(0, 100 - qualityIssueRate * 5) : 85;
      overallScore = round2(deliveryComponent * 0.6 + qualityComponent * 0.4);
    }

    const risks: string[] = [];
    if (onTimePct !== null && onTimePct < 80) risks.push(`On-time delivery is ${onTimePct}% (${lateDeliveries} late deliveries).`);
    if (qualityIssueRate !== null && qualityIssueRate > 2) risks.push(`Quality defect/rejection rate is ${qualityIssueRate}%.`);

    return {
      supplierId: s.id,
      supplierName: s.name,
      totalOrders,
      deliveredOrders,
      onTimeDeliveries,
      lateDeliveries,
      onTimePct,
      avgDelayDays,
      totalValue,
      receivedQty,
      defectiveQty,
      qualityIssueRate,
      overallScore,
      observations,
      risks,
    };
  });
}
