import Link from "next/link";
import { AlertTriangle, ArrowRight, BarChart3, FileSpreadsheet, ShoppingCart, Users } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, StatCard, StatusBadge, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, toNumber } from "@/lib/utils";

export default async function DashboardPage() {
  const ctx = await requireOrgPage();
  const orgId = ctx.org.id;

  const [
    { data: suppliers },
    { data: sessions },
    { data: pos },
    { data: invoices },
    { data: transactions },
  ] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name, is_demo").eq("organization_id", orgId),
    ctx.supabase.from("comparison_sessions").select("id, title, status, category, created_at").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(5),
    ctx.supabase.from("purchase_orders").select("id, po_number, status, total_amount, expected_delivery_date, supplier:suppliers(name)").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(6),
    ctx.supabase.from("invoices").select("id, invoice_number, status, match_status, disputed_amount, total_amount").eq("organization_id", orgId).order("created_at", { ascending: false }).limit(6),
    ctx.supabase.from("procurement_transactions").select("total_amount").eq("organization_id", orgId),
  ]);

  const totalSpend = (transactions ?? []).reduce((s, t) => s + (toNumber(t.total_amount) ?? 0), 0);
  const flaggedInvoices = (invoices ?? []).filter((i) => i.match_status === "discrepancy");
  const totalDisputed = flaggedInvoices.reduce((s, i) => s + (toNumber(i.disputed_amount) ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title={ctx.org.name}
        description="End-to-end procurement intelligence across quotations, purchase orders, deliveries, invoices, and spend."
        actions={
          <Button asChild size="sm">
            <Link href="/quotes">
              <FileSpreadsheet className="h-4 w-4" /> New Quote Session
            </Link>
          </Button>
        }
      />

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Recorded Procurement Spend"
          value={formatCurrency(totalSpend, ctx.org.currency)}
          sub="From ordered POs & ledger"
          icon={BarChart3}
        />
        <StatCard
          label="Active Purchase Orders"
          value={(pos ?? []).filter((p) => p.status !== "cancelled").length}
          sub={`${(pos ?? []).filter((p) => p.status === "partially_received").length} partially received`}
          icon={ShoppingCart}
        />
        <StatCard
          label="Invoice Discrepancies"
          value={flaggedInvoices.length}
          sub={totalDisputed > 0 ? `${formatCurrency(totalDisputed, ctx.org.currency)} disputed` : "All reconciled invoices matched"}
          icon={AlertTriangle}
        />
        <StatCard
          label="Active Suppliers"
          value={(suppliers ?? []).length}
          sub={`${(sessions ?? []).length} recent quote sessions`}
          icon={Users}
        />
      </div>

      {/* Lifecycle Strip */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <SectionTitle
              action={
                <Link href="/quotes" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              }
            >
              Recent Quote Comparison Sessions
            </SectionTitle>
            {(sessions ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No quotation sessions yet.</p>
            ) : (
              <div className="divide-y">
                {(sessions ?? []).map((s) => (
                  <Link key={s.id} href={`/quotes/${s.id}`} className="flex items-center justify-between py-2.5 text-sm hover:bg-slate-50 -mx-2 px-2 rounded-md">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-slate-900">{s.title}</div>
                      <div className="text-xs text-slate-500">{s.category || "General"} · {formatDate(s.created_at)}</div>
                    </div>
                    <StatusBadge status={s.status} />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SectionTitle
              action={
                <Link href="/purchase" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
                  Manage POs &amp; Invoices <ArrowRight className="h-3 w-3" />
                </Link>
              }
            >
              Recent Purchase Orders &amp; Discrepancies
            </SectionTitle>
            {(pos ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No purchase orders yet.</p>
            ) : (
              <div className="divide-y">
                {(pos ?? []).map((p) => {
                  const sup = p.supplier as unknown as { name: string } | null;
                  return (
                    <Link key={p.id} href={`/purchase/orders/${p.id}`} className="flex items-center justify-between py-2.5 text-sm hover:bg-slate-50 -mx-2 px-2 rounded-md">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">{p.po_number}</span>
                          <span className="truncate text-xs text-slate-600">{sup?.name ?? "Supplier"}</span>
                        </div>
                        <div className="text-xs text-slate-500">{formatCurrency(p.total_amount, ctx.org.currency)} · Due {formatDate(p.expected_delivery_date)}</div>
                      </div>
                      <StatusBadge status={p.status} />
                    </Link>
                  );
                })}
              </div>
            )}
            {flaggedInvoices.length > 0 && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50/60 p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-red-900">
                  <span>Open Invoice Discrepancies</span>
                  <Badge variant="danger">{flaggedInvoices.length} flagged</Badge>
                </div>
                <div className="mt-2 space-y-1">
                  {flaggedInvoices.slice(0, 3).map((inv) => (
                    <Link key={inv.id} href={`/purchase/invoices/${inv.id}`} className="flex items-center justify-between text-xs text-red-800 hover:underline">
                      <span className="font-mono">{inv.invoice_number}</span>
                      <span className="font-medium">Disputed: {formatCurrency(inv.disputed_amount, ctx.org.currency)}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
