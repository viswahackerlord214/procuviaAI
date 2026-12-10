"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileCheck2, PackageCheck, Plus, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatCard, StatusBadge, EmptyState } from "@/components/ui/blocks";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import type { GoodsReceipt, Invoice, PurchaseOrder } from "@/lib/types";
import { formatCurrency, formatDate, todayISO, toNumber } from "@/lib/utils";
import { createInvoiceAndReconcileAction, createPurchaseOrderAction } from "@/lib/actions/purchase";

type POWithRel = PurchaseOrder & {
  supplier?: { name: string } | null;
  items: { id: string; product_name: string; quantity: number; unit: string; unit_price: number; tax_pct: number }[];
};

export function PurchaseHub({
  purchaseOrders,
  goodsReceipts,
  invoices,
  suppliers,
  projects = [],
  currency,
  canWrite,
}: {
  purchaseOrders: POWithRel[];
  goodsReceipts: (GoodsReceipt & { po?: { po_number: string } | null; supplier?: { name: string } | null })[];
  invoices: (Invoice & { po?: { po_number: string } | null; supplier?: { name: string } | null })[];
  suppliers: { id: string; name: string }[];
  projects?: { id: string; name: string }[];
  currency: string;
  canWrite: boolean;
}) {
  const activePOs = purchaseOrders.filter((p) => p.status !== "cancelled");
  const flaggedInvoices = invoices.filter((i) => i.match_status === "discrepancy");
  const disputedTotal = flaggedInvoices.reduce((s, i) => s + (toNumber(i.disputed_amount) ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Purchase Management"
        title="Orders, Deliveries & Invoice Reconciliation"
        description="Manage purchase orders, record partial goods receipts (GRNs), and run deterministic three-way invoice matching."
        actions={
          canWrite && (
            <div className="flex flex-wrap gap-2">
              <CreatePODialog suppliers={suppliers} projects={projects} />
              <RecordInvoiceDialog purchaseOrders={purchaseOrders} suppliers={suppliers} />
            </div>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Purchase Orders" value={activePOs.length} icon={ShoppingCart} />
        <StatCard label="Goods Receipts (GRN)" value={goodsReceipts.length} icon={PackageCheck} />
        <StatCard label="Total Invoices" value={invoices.length} icon={FileCheck2} />
        <StatCard
          label="Flagged Discrepancies"
          value={flaggedInvoices.length}
          sub={disputedTotal > 0 ? `${formatCurrency(disputedTotal, currency)} disputed` : "No open disputes"}
          icon={AlertTriangle}
        />
      </div>

      <Tabs defaultValue="orders">
        <TabsList>
          <TabsTrigger value="orders">Purchase Orders ({purchaseOrders.length})</TabsTrigger>
          <TabsTrigger value="grns">Goods Receipts ({goodsReceipts.length})</TabsTrigger>
          <TabsTrigger value="invoices">Invoices &amp; 3-Way Match ({invoices.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          {purchaseOrders.length === 0 ? (
            <EmptyState icon={ShoppingCart} title="No purchase orders yet" description="Create a purchase order or generate one from an approved quotation." />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>PO Number</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Order Date</TableHead>
                    <TableHead>Expected Delivery</TableHead>
                    <TableHead className="text-right">Total Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {purchaseOrders.map((po) => (
                    <TableRow key={po.id}>
                      <TableCell>
                        <Link href={`/purchase/orders/${po.id}`} className="font-mono text-xs font-semibold text-emerald-700 hover:underline">
                          {po.po_number}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">{po.supplier?.name ?? "—"}</TableCell>
                      <TableCell className="text-xs">{formatDate(po.order_date)}</TableCell>
                      <TableCell className="text-xs">{formatDate(po.expected_delivery_date)}</TableCell>
                      <TableCell className="text-right tabular font-medium">{formatCurrency(po.total_amount, currency)}</TableCell>
                      <TableCell><StatusBadge status={po.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="grns">
          {goodsReceipts.length === 0 ? (
            <EmptyState icon={PackageCheck} title="No goods receipts recorded" description="Open an ordered purchase order to record a full or partial goods receipt." />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>GRN Number</TableHead>
                    <TableHead>PO Reference</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Receipt Date</TableHead>
                    <TableHead>Delivery Note</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {goodsReceipts.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell className="font-mono text-xs font-semibold">{g.grn_number}</TableCell>
                      <TableCell>
                        <Link href={`/purchase/orders/${g.purchase_order_id}`} className="font-mono text-xs text-emerald-700 hover:underline">
                          {g.po?.po_number ?? "PO"}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs">{g.supplier?.name ?? "—"}</TableCell>
                      <TableCell className="text-xs">{formatDate(g.receipt_date)}</TableCell>
                      <TableCell className="text-xs">{g.delivery_note_ref || "—"}</TableCell>
                      <TableCell><StatusBadge status={g.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="invoices">
          {invoices.length === 0 ? (
            <EmptyState icon={FileCheck2} title="No invoices recorded" description="Record a supplier invoice to run automatic three-way matching against the PO and GRN." />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>PO Reference</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Invoice Total</TableHead>
                    <TableHead className="text-right">Disputed</TableHead>
                    <TableHead>Match</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <Link href={`/purchase/invoices/${inv.id}`} className="font-mono text-xs font-semibold text-emerald-700 hover:underline">
                          {inv.invoice_number}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{inv.po?.po_number ?? "—"}</TableCell>
                      <TableCell className="text-xs">{inv.supplier?.name ?? "—"}</TableCell>
                      <TableCell className="text-xs">{formatDate(inv.invoice_date)}</TableCell>
                      <TableCell className="text-right tabular font-medium">{formatCurrency(inv.total_amount, currency)}</TableCell>
                      <TableCell className="text-right tabular font-semibold text-red-600">
                        {(toNumber(inv.disputed_amount) ?? 0) > 0 ? formatCurrency(inv.disputed_amount, currency) : "—"}
                      </TableCell>
                      <TableCell><StatusBadge status={inv.match_status} /></TableCell>
                      <TableCell><StatusBadge status={inv.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CreatePODialog({ suppliers, projects }: { suppliers: { id: string; name: string }[]; projects: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [supplierId, setSupplierId] = React.useState(suppliers[0]?.id ?? "");
  const [category, setCategory] = React.useState("Steel");
  const [projectId, setProjectId] = React.useState("");
  const [expectedDate, setExpectedDate] = React.useState(todayISO());
  const [productName, setProductName] = React.useState("");
  const [qty, setQty] = React.useState("100");
  const [unitPrice, setUnitPrice] = React.useState("5000");
  const [taxPct, setTaxPct] = React.useState("18");
  const [delivery, setDelivery] = React.useState("0");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const selectedProj = projects.find((p) => p.id === projectId);
      const res = await createPurchaseOrderAction({
        supplier_id: supplierId,
        order_date: todayISO(),
        expected_delivery_date: expectedDate || null,
        category: category || null,
        project: selectedProj?.name || null,
        project_id: projectId || null,
        delivery_charges: Number(delivery) || 0,
        other_charges: 0,
        items: [{ product_name: productName, quantity: Number(qty) || 1, unit: "units", unit_price: Number(unitPrice) || 0, discount_pct: 0, tax_pct: Number(taxPct) || 0 }],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`PO ${res.data.po_number} created`);
      setOpen(false);
      router.push(`/purchase/orders/${res.data.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-3.5 w-3.5" /> New PO
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Create Purchase Order</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Supplier" required>
              <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Expected Delivery Date">
              <Input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            </Field>
            <Field label="Category">
              <Input value={category} onChange={(e) => setCategory(e.target.value)} />
            </Field>
            <Field label="Project">
              <NativeSelect value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">— No project —</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Product Name" required>
              <Input value={productName} onChange={(e) => setProductName(e.target.value)} required placeholder="TMT Steel Rod 12mm" />
            </Field>
            <Field label="Quantity" required>
              <Input type="number" step="any" value={qty} onChange={(e) => setQty(e.target.value)} required />
            </Field>
            <Field label="Unit Price" required>
              <Input type="number" step="any" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
            </Field>
            <Field label="Tax %">
              <Input type="number" step="any" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
            </Field>
            <Field label="Delivery Charges">
              <Input type="number" step="any" value={delivery} onChange={(e) => setDelivery(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Create Purchase Order</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RecordInvoiceDialog({ purchaseOrders, suppliers }: { purchaseOrders: POWithRel[]; suppliers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [poId, setPoId] = React.useState("");
  const [supplierId, setSupplierId] = React.useState("");
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [productName, setProductName] = React.useState("");
  const [qty, setQty] = React.useState("100");
  const [unitPrice, setUnitPrice] = React.useState("5000");
  const [taxPct, setTaxPct] = React.useState("18");
  const [delivery, setDelivery] = React.useState("0");

  function handleSelectPO(id: string) {
    setPoId(id);
    const po = purchaseOrders.find((p) => p.id === id);
    if (po) {
      setSupplierId(po.supplier_id);
      setDelivery(String(toNumber(po.delivery_charges) ?? 0));
      if (po.items[0]) {
        setProductName(po.items[0].product_name);
        setQty(String(po.items[0].quantity));
        setUnitPrice(String(po.items[0].unit_price));
        setTaxPct(String(po.items[0].tax_pct));
      }
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const po = purchaseOrders.find((p) => p.id === poId);
      const res = await createInvoiceAndReconcileAction({
        invoice_number: invoiceNumber,
        supplier_id: supplierId || null,
        purchase_order_id: poId || null,
        invoice_date: todayISO(),
        delivery_charges: Number(delivery) || 0,
        other_charges: 0,
        items: [
          {
            purchase_order_item_id: po?.items[0]?.id ?? null,
            product_name: productName,
            quantity: Number(qty) || 0,
            unit: "units",
            unit_price: Number(unitPrice) || 0,
            tax_pct: Number(taxPct) || 0,
          },
        ],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.matchStatus === "discrepancy"
          ? `Discrepancy detected! Disputed amount flagged for review.`
          : "Invoice matched cleanly against PO & GRN.",
      );
      setOpen(false);
      router.push(`/purchase/invoices/${res.data.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <FileCheck2 className="h-3.5 w-3.5" /> Record Invoice
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Record Supplier Invoice &amp; Run 3-Way Match</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Link to Purchase Order">
              <NativeSelect value={poId} onChange={(e) => handleSelectPO(e.target.value)}>
                <option value="">— No PO —</option>
                {purchaseOrders.map((p) => <option key={p.id} value={p.id}>{p.po_number} · {p.supplier?.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Supplier">
              <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Invoice Number" required>
              <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} required placeholder="INV-2026-001" />
            </Field>
            <Field label="Product Name" required>
              <Input value={productName} onChange={(e) => setProductName(e.target.value)} required />
            </Field>
            <Field label="Invoiced Quantity" required>
              <Input type="number" step="any" value={qty} onChange={(e) => setQty(e.target.value)} required />
            </Field>
            <Field label="Invoiced Unit Price" required>
              <Input type="number" step="any" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
            </Field>
            <Field label="Tax %">
              <Input type="number" step="any" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
            </Field>
            <Field label="Delivery Charges">
              <Input type="number" step="any" value={delivery} onChange={(e) => setDelivery(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save &amp; Reconcile</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
