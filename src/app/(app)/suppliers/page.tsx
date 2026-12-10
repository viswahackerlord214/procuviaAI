import Link from "next/link";
import { Users } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, EmptyState, StatusBadge } from "@/components/ui/blocks";
import { Card, Badge } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeSupplierScorecards } from "@/lib/services/analytics";
import type { GoodsReceipt, PurchaseOrder, Supplier } from "@/lib/types";
import { formatCurrency, formatPercent } from "@/lib/utils";
import { AddSupplierButton } from "./supplier-form-dialog";

export default async function SuppliersPage() {
  const ctx = await requireOrgPage();
  const [{ data: suppliers }, { data: pos }, { data: grns }, { data: poItems }] = await Promise.all([
    ctx.supabase.from("suppliers").select("*").eq("organization_id", ctx.org.id).order("name"),
    ctx.supabase.from("purchase_orders").select("*").eq("organization_id", ctx.org.id),
    ctx.supabase.from("goods_receipts").select("*").eq("organization_id", ctx.org.id),
    ctx.supabase.from("purchase_order_items").select("purchase_order_id, received_qty, damaged_qty, rejected_qty").eq("organization_id", ctx.org.id),
  ]);

  const supplierList = (suppliers ?? []) as Supplier[];
  const scorecards = computeSupplierScorecards({
    suppliers: supplierList,
    purchaseOrders: (pos ?? []) as PurchaseOrder[],
    goodsReceipts: (grns ?? []) as GoodsReceipt[],
    poItems: poItems ?? [],
  });
  const cardMap = new Map(scorecards.map((c) => [c.supplierId, c]));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Supplier Intelligence"
        title="Suppliers & Scorecards"
        description="Manage supplier profiles and monitor delivery reliability, quality incident rates, and total procurement value."
        actions={ctx.canWrite && <AddSupplierButton />}
      />

      {supplierList.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No suppliers yet"
          description="Add your first supplier to start comparing quotations and tracking performance."
          action={ctx.canWrite && <AddSupplierButton />}
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Supplier</TableHead>
                <TableHead>Categories</TableHead>
                <TableHead>Payment Terms</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Total Value</TableHead>
                <TableHead className="text-right">On-Time %</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {supplierList.map((s) => {
                const sc = cardMap.get(s.id);
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link href={`/suppliers/${s.id}`} className="font-medium text-slate-900 hover:text-emerald-700 hover:underline">
                        {s.name}
                      </Link>
                      <div className="text-xs text-slate-500">{s.email || s.contact_person || "—"}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {(s.categories ?? []).slice(0, 3).map((c) => (
                          <Badge key={c} variant="outline">{c}</Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">{s.payment_terms || "—"}</TableCell>
                    <TableCell className="text-right tabular">{sc?.totalOrders ?? 0}</TableCell>
                    <TableCell className="text-right tabular font-medium">{formatCurrency(sc?.totalValue ?? 0, ctx.org.currency)}</TableCell>
                    <TableCell className="text-right tabular">{sc?.onTimePct != null ? formatPercent(sc.onTimePct) : "—"}</TableCell>
                    <TableCell className="text-right tabular">
                      {sc?.overallScore != null ? (
                        <Badge variant={sc.overallScore >= 80 ? "success" : sc.overallScore >= 60 ? "warning" : "danger"}>
                          {sc.overallScore}/100 ({sc.observations} obs)
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">No data</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={s.status} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
