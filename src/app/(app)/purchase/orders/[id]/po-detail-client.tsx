"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatusBadge, KeyValue, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Progress } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/interactive";
import type { GoodsReceipt, POStatus, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/lib/types";
import { formatCurrency, formatDate, todayISO, toNumber } from "@/lib/utils";
import { recordGoodsReceiptAction, transitionPurchaseOrderAction } from "@/lib/actions/purchase";

export function PODetailClient({
  po,
  items,
  supplier,
  grns,
  invoices,
  currency,
  canWrite,
}: {
  po: PurchaseOrder;
  items: PurchaseOrderItem[];
  supplier: Supplier | null;
  grns: GoodsReceipt[];
  invoices: { id: string; invoice_number: string; status: string; match_status: string; total_amount: unknown; disputed_amount: unknown }[];
  currency: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);

  async function transition(to: POStatus, comment?: string) {
    setBusy(true);
    try {
      const res = await transitionPurchaseOrderAction(po.id, to, comment);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.message || "Status updated");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const canReceive = po.status === "ordered" || po.status === "partially_received";

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/purchase", label: "Purchase Management" }}
        eyebrow="Purchase Order"
        title={po.po_number}
        description={`${supplier?.name ?? "Supplier"} · Ordered ${formatDate(po.order_date)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={po.status} />
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/exports/po/${po.id}`}>
                <Download className="h-3.5 w-3.5" /> Download PDF
              </a>
            </Button>
            {canWrite && po.status === "draft" && (
              <Button size="sm" loading={busy} onClick={() => transition("pending_approval")}>Submit for Approval</Button>
            )}
            {canWrite && po.status === "pending_approval" && (
              <Button size="sm" loading={busy} onClick={() => transition("approved")}>Approve PO</Button>
            )}
            {canWrite && po.status === "approved" && (
              <Button size="sm" loading={busy} onClick={() => transition("ordered")}>Mark as Ordered</Button>
            )}
            {canWrite && canReceive && <RecordGRNDialog poId={po.id} items={items} />}
            {canWrite && ["draft", "pending_approval", "approved", "ordered"].includes(po.status) && grns.length === 0 && (
              <Button size="sm" variant="destructive" onClick={() => setCancelOpen(true)}>Cancel PO</Button>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancel ${po.po_number}?`}
        description="Cancelling removes any committed spend entries for this PO."
        confirmLabel="Cancel PO"
        destructive
        requireComment
        commentLabel="Cancellation reason"
        onConfirm={async (comment) => {
          await transition("cancelled", comment);
        }}
      />

      <Card>
        <CardContent className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
          <KeyValue label="Supplier" value={supplier?.name} />
          <KeyValue label="Expected Delivery" value={formatDate(po.expected_delivery_date)} />
          <KeyValue label="Payment Terms" value={po.payment_terms || "Standard"} />
          <KeyValue label="Category / Project" value={`${po.category || "—"} / ${po.project || "—"}`} />
          <KeyValue label="Grand Total" value={<span className="font-semibold text-emerald-700">{formatCurrency(po.total_amount, currency)}</span>} />
        </CardContent>
      </Card>

      {/* Line Items & Delivery Tracking */}
      <Card>
        <CardContent className="p-5">
          <SectionTitle>Line Items &amp; Delivery Tracking</SectionTitle>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Ordered</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="w-36">Progress</TableHead>
                <TableHead className="text-right">Unit Price</TableHead>
                <TableHead className="text-right">Line Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => {
                const ordered = toNumber(it.quantity) ?? 0;
                const rec = toNumber(it.received_qty) ?? 0;
                const rem = Math.max(0, ordered - rec);
                const pct = ordered > 0 ? Math.round((rec / ordered) * 100) : 0;
                return (
                  <TableRow key={it.id}>
                    <TableCell className="font-medium text-slate-900">{it.product_name}</TableCell>
                    <TableCell className="text-right tabular">{ordered} {it.unit}</TableCell>
                    <TableCell className="text-right tabular font-medium text-emerald-700">{rec}</TableCell>
                    <TableCell className="text-right tabular">{rem}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Progress value={pct} />
                        <span className="text-xs tabular text-slate-500">{pct}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular text-xs">{formatCurrency(it.unit_price, currency)}</TableCell>
                    <TableCell className="text-right tabular font-medium">{formatCurrency(it.line_total, currency)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <SectionTitle>Goods Receipts ({grns.length})</SectionTitle>
            {grns.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">No goods receipts recorded yet.</p>
            ) : (
              <div className="divide-y text-xs">
                {grns.map((g) => (
                  <div key={g.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-mono font-semibold">{g.grn_number}</span>
                      <span className="ml-2 text-slate-500">{formatDate(g.receipt_date)}</span>
                      {g.notes && <div className="text-slate-500">{g.notes}</div>}
                    </div>
                    <StatusBadge status={g.status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <SectionTitle>Linked Invoices ({invoices.length})</SectionTitle>
            {invoices.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">No invoices linked to this PO yet.</p>
            ) : (
              <div className="divide-y text-xs">
                {invoices.map((inv) => (
                  <Link key={inv.id} href={`/purchase/invoices/${inv.id}`} className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-md">
                    <div>
                      <span className="font-mono font-semibold text-emerald-700">{inv.invoice_number}</span>
                      <div className="text-slate-500">{formatCurrency(inv.total_amount as number, currency)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={inv.match_status} />
                      <StatusBadge status={inv.status} />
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

function RecordGRNDialog({ poId, items }: { poId: string; items: PurchaseOrderItem[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [receiptDate, setReceiptDate] = React.useState(todayISO());
  const [deliveryNote, setDeliveryNote] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [qtys, setQtys] = React.useState<Record<string, { rec: string; dmg: string; rej: string }>>(() =>
    Object.fromEntries(
      items.map((i) => [
        i.id,
        { rec: String(Math.max(0, (toNumber(i.quantity) ?? 0) - (toNumber(i.received_qty) ?? 0))), dmg: "0", rej: "0" },
      ]),
    ),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = items.map((i) => ({
        purchase_order_item_id: i.id,
        quantity_received: Number(qtys[i.id]?.rec) || 0,
        quantity_damaged: Number(qtys[i.id]?.dmg) || 0,
        quantity_rejected: Number(qtys[i.id]?.rej) || 0,
      }));
      const res = await recordGoodsReceiptAction({
        purchase_order_id: poId,
        receipt_date: receiptDate,
        delivery_note_ref: deliveryNote || null,
        notes: notes || null,
        items: payload,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Goods receipt recorded");
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="navy">
          <PackageCheck className="h-3.5 w-3.5" /> Record Goods Receipt (GRN)
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Record Goods Receipt Note</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Receipt Date" required>
              <Input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} required />
            </Field>
            <Field label="Delivery Note Reference">
              <Input value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} placeholder="DN-2026-001" />
            </Field>
          </div>
          <div className="space-y-3">
            {items.map((it) => {
              const rem = Math.max(0, (toNumber(it.quantity) ?? 0) - (toNumber(it.received_qty) ?? 0));
              return (
                <div key={it.id} className="rounded-lg border p-3">
                  <div className="text-xs font-semibold text-slate-900">
                    {it.product_name} <span className="font-normal text-slate-500">({rem} {it.unit} remaining)</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-3">
                    <Field label="Received">
                      <Input
                        type="number"
                        step="any"
                        max={rem}
                        value={qtys[it.id]?.rec ?? "0"}
                        onChange={(e) => setQtys((p) => ({ ...p, [it.id]: { ...p[it.id], rec: e.target.value } }))}
                      />
                    </Field>
                    <Field label="Damaged">
                      <Input
                        type="number"
                        step="any"
                        value={qtys[it.id]?.dmg ?? "0"}
                        onChange={(e) => setQtys((p) => ({ ...p, [it.id]: { ...p[it.id], dmg: e.target.value } }))}
                      />
                    </Field>
                    <Field label="Rejected">
                      <Input
                        type="number"
                        step="any"
                        value={qtys[it.id]?.rej ?? "0"}
                        onChange={(e) => setQtys((p) => ({ ...p, [it.id]: { ...p[it.id], rej: e.target.value } }))}
                      />
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>
          <Field label="Notes">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Gate receipt notes…" />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save GRN</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
