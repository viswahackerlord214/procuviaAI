"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  ShoppingCart,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatusBadge, AIBadge, SectionTitle, EmptyState } from "@/components/ui/blocks";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Slider } from "@/components/ui/primitives";
import type { ComparisonResult, ComparisonSession, CriteriaWeights, Quotation, QuotationApproval, QuotationItem } from "@/lib/types";
import type { ProductMatchGroup } from "@/lib/services/comparison";
import { formatCurrency, formatDateTime, toNumber } from "@/lib/utils";
import {
  addManualQuotationAction,
  decideQuotationAction,
  generatePOFromQuotationAction,
  runComparisonAnalysisAction,
  uploadQuotationFileAction,
} from "@/lib/actions/quotes";

type QuoteWithItems = Quotation & { items: QuotationItem[]; supplier_name: string };

export function SessionWorkspace({
  session,
  quotations,
  productMatches,
  latestResult,
  approvals,
  suppliers,
  currency,
  canWrite,
  defaultWeights,
}: {
  session: ComparisonSession;
  quotations: QuoteWithItems[];
  productMatches: ProductMatchGroup[];
  latestResult: ComparisonResult | null;
  approvals: QuotationApproval[];
  suppliers: { id: string; name: string }[];
  currency: string;
  canWrite: boolean;
  defaultWeights: CriteriaWeights;
}) {
  const router = useRouter();
  const [weights, setWeights] = React.useState<CriteriaWeights>(defaultWeights);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [poBusy, setPoBusy] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const costs = quotations.map((q) => toNumber(q.total_amount) ?? 0).filter((c) => c > 0);
  const minCost = costs.length ? Math.min(...costs) : null;
  const maxCost = costs.length > 1 ? Math.max(...costs) : null;
  const days = quotations.map((q) => q.delivery_days).filter((d): d is number => d !== null);
  const minDays = days.length ? Math.min(...days) : null;

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await uploadQuotationFileAction(session.id, fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Extracted via ${res.data.method}${res.data.needsReview ? " — flagged for review" : ""}`);
      router.refresh();
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleAnalyze() {
    setAnalyzing(true);
    try {
      const res = await runComparisonAnalysisAction(session.id, weights);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Comparison analysis complete");
      router.refresh();
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleDecide(quotationId: string, action: "approve" | "reject" | "request_clarification") {
    const res = await decideQuotationAction({ sessionId: session.id, quotationId, action });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Quotation ${action.replace(/_/g, " ")}`);
    router.refresh();
  }

  async function handleGeneratePO(quotationId: string) {
    setPoBusy(quotationId);
    try {
      const res = await generatePOFromQuotationAction(session.id, quotationId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Purchase Order ${res.data.po_number} created`);
      router.push(`/purchase/orders/${res.data.id}`);
    } finally {
      setPoBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/quotes", label: "All Sessions" }}
        eyebrow="Quote Intelligence"
        title={session.title}
        description={session.description || `${session.category || "General"} · ${quotations.length} supplier quotation(s)`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={session.status} />
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/exports/comparison/${session.id}?format=pdf`}>
                <Download className="h-3.5 w-3.5" /> PDF
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/exports/comparison/${session.id}?format=xlsx`}>
                <Download className="h-3.5 w-3.5" /> Excel
              </a>
            </Button>
            {canWrite && (
              <>
                <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp" className="hidden" onChange={handleFileUpload} />
                <Button variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" /> Upload Quote File
                </Button>
                <ManualQuoteDialog sessionId={session.id} suppliers={suppliers} />
              </>
            )}
          </div>
        }
      />

      {/* Side-by-Side Comparison Table */}
      {quotations.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="No quotations in this session yet"
          description="Upload supplier quotation files (PDF, Excel, CSV, Image) or enter a quotation manually to begin comparing."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Side-by-Side Quotation Comparison</CardTitle>
            <CardDescription>Deterministic landed cost breakdown with lowest price, best delivery, and missing field highlights.</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Supplier</TableHead>
                <TableHead>Products</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="text-right">Tax</TableHead>
                <TableHead className="text-right">Delivery</TableHead>
                <TableHead className="text-right">Total Landed Cost</TableHead>
                <TableHead>Lead Time</TableHead>
                <TableHead>Warranty</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Status</TableHead>
                {canWrite && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotations.map((q) => {
                const total = toNumber(q.total_amount) ?? 0;
                const isLowest = minCost !== null && total === minCost && total > 0;
                const isHighest = maxCost !== null && total === maxCost && maxCost !== minCost;
                const isFastest = minDays !== null && q.delivery_days === minDays;
                const isRec = latestResult?.recommended_quotation_id === q.id;

                return (
                  <TableRow key={q.id} className={isRec ? "bg-emerald-50/40" : ""}>
                    <TableCell>
                      <div className="font-medium text-slate-900">{q.supplier_name}</div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[11px] text-slate-500">{q.quotation_number || "No ref"}</span>
                        {isRec && <Badge variant="success">Recommended</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      {q.items.map((it) => (
                        <div key={it.id} className="truncate text-xs">
                          <span className="font-medium">{it.product_name}</span>{" "}
                          <span className="text-slate-500">({toNumber(it.quantity) ?? "?"} {it.unit ?? ""})</span>
                        </div>
                      ))}
                    </TableCell>
                    <TableCell className="text-right tabular text-xs">{formatCurrency(q.subtotal, currency)}</TableCell>
                    <TableCell className="text-right tabular text-xs">{formatCurrency(q.tax_total, currency)}</TableCell>
                    <TableCell className="text-right tabular text-xs">
                      {(toNumber(q.delivery_charges) ?? 0) === 0 ? <Badge variant="success">Free</Badge> : formatCurrency(q.delivery_charges, currency)}
                    </TableCell>
                    <TableCell className="text-right tabular font-semibold">
                      <div>{formatCurrency(total, currency)}</div>
                      {isLowest && <Badge variant="success" className="mt-0.5">Lowest</Badge>}
                      {isHighest && <Badge variant="warning" className="mt-0.5">Highest</Badge>}
                    </TableCell>
                    <TableCell className="text-xs">
                      {q.delivery_days != null ? (
                        <span className="inline-flex items-center gap-1">
                          {q.delivery_days}d {isFastest && <Badge variant="info">Fastest</Badge>}
                        </span>
                      ) : (
                        <Badge variant="warning">Missing</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">{q.warranty || <Badge variant="outline">Missing</Badge>}</TableCell>
                    <TableCell className="text-xs">{q.payment_terms || <Badge variant="outline">Missing</Badge>}</TableCell>
                    <TableCell>
                      <StatusBadge status={q.status} />
                    </TableCell>
                    {canWrite && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {q.status !== "approved" ? (
                            <>
                              <Button size="sm" variant="outline" onClick={() => handleDecide(q.id, "approve")} title="Approve quotation">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => handleDecide(q.id, "reject")} title="Reject quotation">
                                <XCircle className="h-3.5 w-3.5 text-slate-400" />
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" loading={poBusy === q.id} onClick={() => handleGeneratePO(q.id)}>
                              <ShoppingCart className="h-3.5 w-3.5" /> Create PO
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Product Normalization & Spec Mismatch Panel */}
      {productMatches.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Product Normalization &amp; Specification Matching</CardTitle>
            <CardDescription>Groups equivalent supplier line items (e.g., TMT Steel Rod 12mm ↔ Reinforcement Bar 12 MM) and flags specification mismatches.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {productMatches.map((pm) => (
              <div key={pm.canonicalKey} className="rounded-lg border p-3 text-xs">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900">
                    Normalized Group: <span className="font-mono text-emerald-700">{pm.canonicalKey}</span> ({pm.items.length} quote line(s))
                  </div>
                  {pm.specMismatch ? (
                    <Badge variant="danger"><AlertTriangle className="h-3 w-3" /> {pm.mismatchReason}</Badge>
                  ) : (
                    <Badge variant="success">Specs aligned</Badge>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {pm.items.map((it, idx) => (
                    <div key={idx} className="rounded-md bg-slate-50 px-2.5 py-1.5 text-slate-700">
                      <span className="font-medium">{it.supplierName}:</span> {it.productName} — {formatCurrency(it.unitPrice, currency)}/{it.unit ?? "unit"}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Configurable Weights & AI Recommendation Engine */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Evaluation Criteria Weights</CardTitle>
            <CardDescription>Adjust priority weights and run the Recommendation Engine.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(
              [
                ["cost", "Total Landed Cost"],
                ["specs", "Specification Completeness"],
                ["delivery", "Delivery Lead Time"],
                ["warranty", "Warranty Coverage"],
                ["payment", "Payment Terms"],
                ["history", "Supplier History"],
              ] as [keyof CriteriaWeights, string][]
            ).map(([k, label]) => (
              <div key={k} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700">{label}</span>
                  <span className="font-mono font-semibold text-slate-900">{weights[k]}%</span>
                </div>
                <Slider
                  value={[weights[k]]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={([v]) => setWeights((prev) => ({ ...prev, [k]: v }))}
                />
              </div>
            ))}
            {canWrite && (
              <Button className="w-full" onClick={handleAnalyze} loading={analyzing} disabled={quotations.length === 0}>
                <Sparkles className="h-4 w-4" /> Run Recommendation Engine
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Supplier Recommendation &amp; Evidence</CardTitle>
              {latestResult && <AIBadge mode={latestResult.generated_by} />}
            </div>
            <CardDescription>Explainable recommendation grounded in quotation data and weighted criteria.</CardDescription>
          </CardHeader>
          <CardContent>
            {!latestResult ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Click <strong>Run Recommendation Engine</strong> to score quotations and generate an explainable recommendation.
              </p>
            ) : (
              <div className="space-y-4 text-sm">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
                  <div className="font-semibold text-emerald-950">{latestResult.summary}</div>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-900/90">{latestResult.explanation}</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Advantages</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {((latestResult.advantages as string[]) ?? []).map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Disadvantages &amp; Risks</div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {[...((latestResult.disadvantages as string[]) ?? []), ...((latestResult.risks as string[]) ?? [])].map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {Array.isArray(latestResult.evidence) && latestResult.evidence.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Supporting Quotation Evidence</div>
                    <div className="mt-1.5 space-y-1">
                      {(latestResult.evidence as { quote_ref: string; claim: string }[]).map((ev, i) => (
                        <div key={i} className="rounded-md bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">{ev.quote_ref}:</span> {ev.claim}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Approval History */}
      {approvals.length > 0 && (
        <Card>
          <CardContent className="p-5">
            <SectionTitle>Approval &amp; Decision History</SectionTitle>
            <div className="divide-y text-xs">
              {approvals.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={a.action} />
                    <span className="text-slate-700">{a.comment || "Decision recorded"}</span>
                  </div>
                  <span className="text-slate-400">{formatDateTime(a.created_at)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ManualQuoteDialog({ sessionId, suppliers }: { sessionId: string; suppliers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [supplierId, setSupplierId] = React.useState("");
  const [supplierName, setSupplierName] = React.useState("");
  const [quoteNo, setQuoteNo] = React.useState("");
  const [productName, setProductName] = React.useState("TMT Steel Rod 12mm");
  const [qty, setQty] = React.useState("100");
  const [unitPrice, setUnitPrice] = React.useState("5000");
  const [taxPct, setTaxPct] = React.useState("18");
  const [delivery, setDelivery] = React.useState("10000");
  const [days, setDays] = React.useState("5");
  const [warranty, setWarranty] = React.useState("12 months");
  const [paymentTerms, setPaymentTerms] = React.useState("Net 30");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const selectedSup = suppliers.find((s) => s.id === supplierId);
      const res = await addManualQuotationAction({
        session_id: sessionId,
        supplier_id: supplierId || null,
        supplier_name_raw: selectedSup?.name || supplierName,
        quotation_number: quoteNo || null,
        delivery_charges: Number(delivery) || 0,
        other_charges: 0,
        delivery_days: days ? Number(days) : null,
        warranty: warranty || null,
        warranty_months: warranty.match(/(\d+)/) ? Number(warranty.match(/(\d+)/)![1]) : null,
        payment_terms: paymentTerms || null,
        payment_days: paymentTerms.match(/(\d+)/) ? Number(paymentTerms.match(/(\d+)/)![1]) : null,
        items: [
          {
            product_name: productName,
            quantity: Number(qty) || 1,
            unit: "units",
            unit_price: Number(unitPrice) || 0,
            discount_pct: 0,
            tax_pct: Number(taxPct) || 0,
          },
        ],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Quotation added");
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-3.5 w-3.5" /> Add Manual Quote
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Add Supplier Quotation</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Existing Supplier">
              <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— Or type supplier name —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Supplier Name (if new)" required={!supplierId}>
              <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} required={!supplierId} placeholder="Prime Metals" />
            </Field>
            <Field label="Quotation Number">
              <Input value={quoteNo} onChange={(e) => setQuoteNo(e.target.value)} placeholder="QT-2026-001" />
            </Field>
            <Field label="Product Name" required>
              <Input value={productName} onChange={(e) => setProductName(e.target.value)} required />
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
            <Field label="Delivery Lead Time (days)">
              <Input type="number" value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
            <Field label="Warranty">
              <Input value={warranty} onChange={(e) => setWarranty(e.target.value)} />
            </Field>
            <Field label="Payment Terms">
              <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save Quotation</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
