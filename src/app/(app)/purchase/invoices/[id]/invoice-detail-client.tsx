"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, PauseCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatusBadge, KeyValue, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui/interactive";
import type { Invoice, InvoiceDiscrepancy, InvoiceItem, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/lib/types";
import { formatCurrency, formatDate, toNumber } from "@/lib/utils";
import { resolveDiscrepancyAction, reviewInvoiceAction } from "@/lib/actions/purchase";

export function InvoiceDetailClient({
  invoice,
  items,
  discrepancies,
  supplier,
  po,
  poItems,
  currency,
  canWrite,
}: {
  invoice: Invoice;
  items: InvoiceItem[];
  discrepancies: InvoiceDiscrepancy[];
  supplier: Supplier | null;
  po: PurchaseOrder | null;
  poItems: PurchaseOrderItem[];
  currency: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [decision, setDecision] = React.useState<"approved" | "rejected" | "on_hold" | null>(null);
  const [resolveTarget, setResolveTarget] = React.useState<InvoiceDiscrepancy | null>(null);

  const openDiscrepancies = discrepancies.filter((d) => d.status === "open");

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/purchase", label: "Purchase Management" }}
        eyebrow="Three-Way Invoice Reconciliation"
        title={invoice.invoice_number}
        description={`${supplier?.name ?? "Supplier"} · Invoice Date ${formatDate(invoice.invoice_date)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={invoice.match_status} />
            <StatusBadge status={invoice.status} />
            {canWrite && invoice.status !== "approved" && invoice.status !== "rejected" && (
              <>
                <Button size="sm" onClick={() => setDecision("approved")}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDecision("on_hold")}>
                  <PauseCircle className="h-3.5 w-3.5" /> Hold
                </Button>
                <Button size="sm" variant="destructive" onClick={() => setDecision("rejected")}>
                  <XCircle className="h-3.5 w-3.5" /> Reject
                </Button>
              </>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={decision !== null}
        onOpenChange={(o) => !o && setDecision(null)}
        title={`Mark invoice as ${decision?.replace(/_/g, " ")}?`}
        description={
          decision === "approved" && openDiscrepancies.length > 0
            ? "There are still open discrepancies on this invoice. Provide an explicit approval note."
            : "Human review is recorded in the audit log."
        }
        confirmLabel="Confirm"
        destructive={decision === "rejected"}
        requireComment={decision === "approved" && openDiscrepancies.length > 0 ? true : "optional"}
        commentLabel="Review note"
        onConfirm={async (note) => {
          if (!decision) return;
          const res = await reviewInvoiceAction(invoice.id, decision, note);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(res.message || "Invoice updated");
            router.refresh();
          }
        }}
      />

      <ConfirmDialog
        open={resolveTarget !== null}
        onOpenChange={(o) => !o && setResolveTarget(null)}
        title="Resolve Discrepancy"
        description={resolveTarget?.description}
        confirmLabel="Mark Resolved"
        requireComment
        commentLabel="Resolution note (e.g. Credit note issued)"
        onConfirm={async (note) => {
          if (!resolveTarget) return;
          const res = await resolveDiscrepancyAction(resolveTarget.id, invoice.id, "resolved", note);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success("Discrepancy resolved");
            router.refresh();
          }
        }}
      />

      {/* Summary Banner */}
      <Card>
        <CardContent className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
          <KeyValue
            label="Purchase Order"
            value={po ? <Link href={`/purchase/orders/${po.id}`} className="font-mono text-emerald-700 hover:underline">{po.po_number}</Link> : "Unlinked"}
          />
          <KeyValue label="PO Total" value={po ? formatCurrency(po.total_amount, currency) : "—"} />
          <KeyValue label="Invoice Total" value={formatCurrency(invoice.total_amount, currency)} />
          <KeyValue
            label="Disputed Amount"
            value={
              <span className={(toNumber(invoice.disputed_amount) ?? 0) > 0 ? "font-semibold text-red-600" : "text-emerald-700"}>
                {formatCurrency(invoice.disputed_amount, currency)}
              </span>
            }
          />
          <KeyValue label="Open Discrepancies" value={openDiscrepancies.length} />
        </CardContent>
      </Card>

      {/* Discrepancies */}
      {discrepancies.length > 0 && (
        <Card className="border-red-200">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
              <AlertTriangle className="h-4 w-4 text-red-600" /> Three-Way Matching Discrepancies (Deterministic)
            </div>
            <div className="divide-y">
              {discrepancies.map((d) => (
                <div key={d.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge variant={d.severity === "high" ? "danger" : "warning"}>{d.type.replace(/_/g, " ")}</Badge>
                      <StatusBadge status={d.status} />
                      {(toNumber(d.disputed_amount) ?? 0) > 0 && (
                        <span className="text-xs font-semibold text-red-700">
                          Disputed: {formatCurrency(d.disputed_amount, currency)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-800">{d.description}</p>
                    {d.resolution_note && <p className="text-xs text-emerald-700">Resolution: {d.resolution_note}</p>}
                  </div>
                  {canWrite && d.status === "open" && (
                    <Button size="sm" variant="outline" onClick={() => setResolveTarget(d)}>
                      Resolve
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Line-by-line 3-Way Comparison Table */}
      <Card>
        <CardContent className="p-5">
          <SectionTitle>Line-by-Line Three-Way Match (PO vs GRN vs Invoice)</SectionTitle>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">PO Qty</TableHead>
                <TableHead className="text-right">GRN Received</TableHead>
                <TableHead className="text-right">Invoiced Qty</TableHead>
                <TableHead className="text-right">PO Price</TableHead>
                <TableHead className="text-right">Invoice Price</TableHead>
                <TableHead className="text-right">Line Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => {
                const poi = poItems.find((p) => p.id === it.purchase_order_item_id || p.product_name.toLowerCase() === it.product_name.toLowerCase());
                const invQty = toNumber(it.quantity) ?? 0;
                const recQty = poi ? toNumber(poi.received_qty) ?? 0 : null;
                const qtyFlag = recQty !== null && invQty > recQty;
                return (
                  <TableRow key={it.id} className={qtyFlag ? "bg-red-50/40" : ""}>
                    <TableCell className="font-medium text-slate-900">{it.product_name}</TableCell>
                    <TableCell className="text-right tabular">{poi ? toNumber(poi.quantity) : "—"}</TableCell>
                    <TableCell className="text-right tabular font-medium">{recQty ?? "—"}</TableCell>
                    <TableCell className={`text-right tabular font-semibold ${qtyFlag ? "text-red-600" : ""}`}>{invQty}</TableCell>
                    <TableCell className="text-right tabular text-xs">{poi ? formatCurrency(poi.unit_price, currency) : "—"}</TableCell>
                    <TableCell className="text-right tabular text-xs">{formatCurrency(it.unit_price, currency)}</TableCell>
                    <TableCell className="text-right tabular font-medium">{formatCurrency(it.line_total, currency)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
