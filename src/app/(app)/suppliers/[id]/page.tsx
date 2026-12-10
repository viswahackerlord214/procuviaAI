import { notFound } from "next/navigation";
import Link from "next/link";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, StatCard, StatusBadge, KeyValue, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { computeSupplierScorecards } from "@/lib/services/analytics";
import type { GoodsReceipt, PurchaseOrder, Supplier } from "@/lib/types";
import { formatCurrency, formatDate, formatPercent } from "@/lib/utils";

export default async function SupplierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgPage();
  const { id } = await params;

  const { data: supplier } = await ctx.supabase
    .from("suppliers")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!supplier) notFound();

  const [{ data: pos }, { data: grns }, { data: poItems }] = await Promise.all([
    ctx.supabase.from("purchase_orders").select("*").eq("supplier_id", id).eq("organization_id", ctx.org.id).order("created_at", { ascending: false }),
    ctx.supabase.from("goods_receipts").select("*").eq("supplier_id", id).eq("organization_id", ctx.org.id),
    ctx.supabase.from("purchase_order_items").select("purchase_order_id, received_qty, damaged_qty, rejected_qty").eq("organization_id", ctx.org.id),
  ]);

  const [scorecard] = computeSupplierScorecards({
    suppliers: [supplier as Supplier],
    purchaseOrders: (pos ?? []) as PurchaseOrder[],
    goodsReceipts: (grns ?? []) as GoodsReceipt[],
    poItems: poItems ?? [],
  });

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/suppliers", label: "All Suppliers" }}
        title={supplier.name}
        description={supplier.company_name || "Supplier profile and historical scorecard"}
        actions={<StatusBadge status={supplier.status} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Overall Score"
          value={scorecard.overallScore != null ? `${scorecard.overallScore}/100` : "Insufficient data"}
          sub={`${scorecard.observations} recorded observation(s)`}
        />
        <StatCard
          label="On-Time Delivery"
          value={scorecard.onTimePct != null ? formatPercent(scorecard.onTimePct) : "—"}
          sub={`${scorecard.onTimeDeliveries} on-time · ${scorecard.lateDeliveries} late`}
        />
        <StatCard
          label="Quality Issue Rate"
          value={scorecard.qualityIssueRate != null ? formatPercent(scorecard.qualityIssueRate) : "—"}
          sub={`${scorecard.defectiveQty} defective of ${scorecard.receivedQty} received`}
        />
        <StatCard
          label="Total Procurement Value"
          value={formatCurrency(scorecard.totalValue, ctx.org.currency)}
          sub={`${scorecard.totalOrders} purchase order(s)`}
        />
      </div>

      {scorecard.risks.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="p-4 text-xs text-amber-900">
            <div className="font-semibold">Supplier Risk Signals</div>
            <ul className="mt-1 list-disc pl-4 space-y-0.5">
              {scorecard.risks.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardContent className="p-5 space-y-3">
            <SectionTitle>Profile Details</SectionTitle>
            <dl className="grid grid-cols-2 gap-3">
              <KeyValue label="Contact" value={supplier.contact_person} />
              <KeyValue label="Email" value={supplier.email} />
              <KeyValue label="Phone" value={supplier.phone} />
              <KeyValue label="Payment Terms" value={supplier.payment_terms} />
              <KeyValue label="Tax ID" value={supplier.tax_id} />
              <KeyValue label="City" value={supplier.city} />
            </dl>
            {(supplier.categories ?? []).length > 0 && (
              <div className="pt-2 flex flex-wrap gap-1.5">
                {supplier.categories.map((c: string) => (
                  <Badge key={c} variant="outline">{c}</Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardContent className="p-5">
            <SectionTitle>Purchase Order History</SectionTitle>
            {(pos ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No purchase orders with this supplier yet.</p>
            ) : (
              <div className="divide-y">
                {(pos ?? []).map((p) => (
                  <Link key={p.id} href={`/purchase/orders/${p.id}`} className="flex items-center justify-between py-2.5 text-sm hover:bg-slate-50 -mx-2 px-2 rounded-md">
                    <div>
                      <span className="font-mono text-xs font-semibold">{p.po_number}</span>
                      <span className="ml-2 text-xs text-slate-500">{formatDate(p.order_date)}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium tabular">{formatCurrency(p.total_amount, ctx.org.currency)}</span>
                      <StatusBadge status={p.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
