"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  PauseCircle,
  RotateCcw,
  ShoppingCart,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatCard, StatusBadge, EmptyState } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/interactive";
import { formatCurrency, formatDate, toNumber } from "@/lib/utils";
import { reviewInvoiceAction, transitionPurchaseOrderAction } from "@/lib/actions/purchase";
import { decideQuotationAction } from "@/lib/actions/quotes";
import { reviewDailySiteReportAction } from "@/lib/actions/sitepulse";

export function ApprovalsClient({
  pendingPOs,
  pendingSessions,
  latestResultBySession,
  pendingInvoices,
  pendingReports,
  supplierMap,
  projectMap,
  profileMap,
  currency,
  canApprove,
}: {
  pendingPOs: {
    id: string;
    po_number: string;
    supplier_id: string;
    project: string | null;
    category: string | null;
    order_date: string;
    expected_delivery_date: string | null;
    total_amount: unknown;
    status: string;
  }[];
  pendingSessions: {
    id: string;
    title: string;
    category: string | null;
    project: string | null;
    status: string;
    created_at: string;
  }[];
  latestResultBySession: Record<string, { summary: string | null; recommended_quotation_id: string | null }>;
  pendingInvoices: {
    id: string;
    invoice_number: string;
    supplier_id: string | null;
    purchase_order_id: string | null;
    invoice_date: string | null;
    total_amount: unknown;
    disputed_amount: unknown;
    match_status: string;
    status: string;
  }[];
  pendingReports: {
    id: string;
    project_id: string;
    report_date: string;
    submitted_by: string | null;
    work_completed: string;
    delays_issues: string | null;
    status: string;
    created_at: string;
  }[];
  supplierMap: Record<string, string>;
  projectMap: Record<string, string>;
  profileMap: Record<string, string>;
  currency: string;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [cancelPoTarget, setCancelPoTarget] = React.useState<{ id: string; po_number: string } | null>(null);
  const [invoiceDecision, setInvoiceDecision] = React.useState<{
    id: string;
    invoice_number: string;
    decision: "approved" | "rejected" | "on_hold";
    hasDiscrepancy: boolean;
  } | null>(null);

  const totalPending = pendingPOs.length + pendingSessions.length + pendingInvoices.length + pendingReports.length;

  async function runAction(key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setBusyId(key);
    try {
      const res = await fn();
      if (!res.ok) toast.error(res.error || "Action failed");
      else {
        toast.success(res.message || "Updated");
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin Approval Center"
        title="Pending Approvals"
        description="Review and approve purchase orders, supplier quotation selections, invoices, and submitted SitePulse daily reports from one place."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Purchase Orders" value={pendingPOs.length} sub="Awaiting PO approval" icon={ShoppingCart} />
        <StatCard label="Quote Comparisons" value={pendingSessions.length} sub="Ready for supplier decision" icon={FileSpreadsheet} />
        <StatCard label="Invoices to Review" value={pendingInvoices.length} sub="Pending human review" icon={FileCheck2} />
        <StatCard label="SitePulse Reports" value={pendingReports.length} sub="Submitted daily reports" icon={ClipboardCheck} />
      </div>

      {totalPending === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="All caught up!"
          description="There are no pending purchase orders, quotations, invoices, or site reports waiting for approval right now."
        />
      ) : (
        <Tabs defaultValue={pendingPOs.length > 0 ? "pos" : pendingSessions.length > 0 ? "quotes" : pendingInvoices.length > 0 ? "invoices" : "reports"}>
          <TabsList>
            <TabsTrigger value="pos"><ShoppingCart /> Purchase Orders ({pendingPOs.length})</TabsTrigger>
            <TabsTrigger value="quotes"><FileSpreadsheet /> Quotations ({pendingSessions.length})</TabsTrigger>
            <TabsTrigger value="invoices"><FileCheck2 /> Invoices ({pendingInvoices.length})</TabsTrigger>
            <TabsTrigger value="reports"><ClipboardCheck /> SitePulse Reports ({pendingReports.length})</TabsTrigger>
          </TabsList>

          {/* 1. Purchase Orders */}
          <TabsContent value="pos" className="space-y-3">
            {pendingPOs.length === 0 ? (
              <EmptyState icon={ShoppingCart} title="No POs pending approval" description="Purchase orders submitted for approval will appear here." />
            ) : (
              pendingPOs.map((po) => (
                <Card key={po.id}>
                  <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/purchase/orders/${po.id}`} className="font-mono text-sm font-semibold text-emerald-700 hover:underline">
                          {po.po_number}
                        </Link>
                        <StatusBadge status={po.status} />
                        {po.project && <Badge variant="outline">{po.project}</Badge>}
                      </div>
                      <div className="text-xs text-slate-600">
                        Supplier: <strong>{supplierMap[po.supplier_id] || "Supplier"}</strong> · Total:{" "}
                        <strong>{formatCurrency(po.total_amount as number, currency)}</strong> · Due {formatDate(po.expected_delivery_date)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/purchase/orders/${po.id}`}>Inspect</Link>
                      </Button>
                      {canApprove && (
                        <>
                          <Button
                            size="sm"
                            loading={busyId === `po-app-${po.id}`}
                            onClick={() => runAction(`po-app-${po.id}`, () => transitionPurchaseOrderAction(po.id, "approved"))}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve PO
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            loading={busyId === `po-ret-${po.id}`}
                            onClick={() => runAction(`po-ret-${po.id}`, () => transitionPurchaseOrderAction(po.id, "draft", "Returned for revision"))}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Return to Draft
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => setCancelPoTarget({ id: po.id, po_number: po.po_number })}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </TabsContent>

          {/* 2. Quote Comparisons */}
          <TabsContent value="quotes" className="space-y-3">
            {pendingSessions.length === 0 ? (
              <EmptyState icon={FileSpreadsheet} title="No quotation comparisons waiting" description="Analyzed quotation sessions ready for supplier approval appear here." />
            ) : (
              pendingSessions.map((s) => {
                const rec = latestResultBySession[s.id];
                return (
                  <Card key={s.id}>
                    <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/quotes/${s.id}`} className="text-sm font-semibold text-slate-900 hover:text-emerald-700 hover:underline">
                            {s.title}
                          </Link>
                          <StatusBadge status={s.status} />
                          {s.project && <Badge variant="outline">{s.project}</Badge>}
                        </div>
                        {rec?.summary && <p className="text-xs text-emerald-800">{rec.summary}</p>}
                        <div className="text-xs text-slate-500">Created {formatDate(s.created_at)}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/quotes/${s.id}`}>View Comparison</Link>
                        </Button>
                        {canApprove && rec?.recommended_quotation_id && (
                          <Button
                            size="sm"
                            loading={busyId === `q-app-${s.id}`}
                            onClick={() =>
                              runAction(`q-app-${s.id}`, () =>
                                decideQuotationAction({
                                  sessionId: s.id,
                                  quotationId: rec.recommended_quotation_id!,
                                  action: "approve",
                                  comment: "Approved recommended quotation from Approvals Center",
                                }),
                              )
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve Recommended
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </TabsContent>

          {/* 3. Invoices */}
          <TabsContent value="invoices" className="space-y-3">
            {pendingInvoices.length === 0 ? (
              <EmptyState icon={FileCheck2} title="No invoices pending review" description="All supplier invoices have been reviewed." />
            ) : (
              pendingInvoices.map((inv) => {
                const disputed = toNumber(inv.disputed_amount) ?? 0;
                const hasDisc = inv.match_status === "discrepancy" || disputed > 0;
                return (
                  <Card key={inv.id} className={hasDisc ? "border-red-200" : ""}>
                    <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/purchase/invoices/${inv.id}`} className="font-mono text-sm font-semibold text-emerald-700 hover:underline">
                            {inv.invoice_number}
                          </Link>
                          <StatusBadge status={inv.match_status} />
                          <StatusBadge status={inv.status} />
                        </div>
                        <div className="text-xs text-slate-600">
                          Supplier: <strong>{inv.supplier_id ? supplierMap[inv.supplier_id] || "Supplier" : "—"}</strong> · Total:{" "}
                          <strong>{formatCurrency(inv.total_amount as number, currency)}</strong>
                          {disputed > 0 && (
                            <span className="ml-2 font-semibold text-red-600">
                              · Disputed: {formatCurrency(disputed, currency)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/purchase/invoices/${inv.id}`}>Inspect 3-Way Match</Link>
                        </Button>
                        {canApprove && (
                          <>
                            <Button
                              size="sm"
                              onClick={() =>
                                setInvoiceDecision({
                                  id: inv.id,
                                  invoice_number: inv.invoice_number,
                                  decision: "approved",
                                  hasDiscrepancy: hasDisc,
                                })
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setInvoiceDecision({
                                  id: inv.id,
                                  invoice_number: inv.invoice_number,
                                  decision: "on_hold",
                                  hasDiscrepancy: hasDisc,
                                })
                              }
                            >
                              <PauseCircle className="h-3.5 w-3.5" /> Hold
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                setInvoiceDecision({
                                  id: inv.id,
                                  invoice_number: inv.invoice_number,
                                  decision: "rejected",
                                  hasDiscrepancy: hasDisc,
                                })
                              }
                            >
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </Button>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </TabsContent>

          {/* 4. SitePulse Daily Reports */}
          <TabsContent value="reports" className="space-y-3">
            {pendingReports.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title="No site reports awaiting review" description="Submitted daily progress reports from SitePulse will appear here." />
            ) : (
              pendingReports.map((rep) => (
                <Card key={rep.id}>
                  <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{projectMap[rep.project_id] || "Project"}</span>
                        <Badge variant="outline">{formatDate(rep.report_date)}</Badge>
                        <StatusBadge status={rep.status} />
                      </div>
                      <p className="line-clamp-2 text-xs text-slate-600">{rep.work_completed}</p>
                      <div className="text-[11px] text-slate-400">
                        Submitted by {rep.submitted_by ? profileMap[rep.submitted_by] || "Site Engineer" : "Site Engineer"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/sitepulse?project=${rep.project_id}&tab=reports`}>View Report</Link>
                      </Button>
                      {canApprove && (
                        <Button
                          size="sm"
                          loading={busyId === `rep-${rep.id}`}
                          onClick={() => runAction(`rep-${rep.id}`, () => reviewDailySiteReportAction(rep.id, rep.project_id))}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Mark Reviewed
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </TabsContent>
        </Tabs>
      )}

      {/* Cancel PO Confirmation */}
      <ConfirmDialog
        open={Boolean(cancelPoTarget)}
        onOpenChange={(o) => !o && setCancelPoTarget(null)}
        title={`Cancel ${cancelPoTarget?.po_number}?`}
        description="Provide a reason for cancelling this purchase order."
        confirmLabel="Cancel PO"
        destructive
        requireComment
        commentLabel="Cancellation reason"
        onConfirm={async (comment) => {
          if (!cancelPoTarget) return;
          await runAction(`po-can-${cancelPoTarget.id}`, () => transitionPurchaseOrderAction(cancelPoTarget.id, "cancelled", comment));
        }}
      />

      {/* Invoice Decision Confirmation */}
      <ConfirmDialog
        open={Boolean(invoiceDecision)}
        onOpenChange={(o) => !o && setInvoiceDecision(null)}
        title={`Mark ${invoiceDecision?.invoice_number} as ${invoiceDecision?.decision.replace(/_/g, " ")}?`}
        description={
          invoiceDecision?.decision === "approved" && invoiceDecision.hasDiscrepancy
            ? "This invoice has open 3-way match discrepancies. Provide an explicit approval note."
            : "This decision will be recorded in the audit log."
        }
        confirmLabel="Confirm"
        destructive={invoiceDecision?.decision === "rejected"}
        requireComment={invoiceDecision?.decision === "approved" && invoiceDecision.hasDiscrepancy ? true : "optional"}
        commentLabel="Review note"
        onConfirm={async (note) => {
          if (!invoiceDecision) return;
          await runAction(`inv-${invoiceDecision.id}`, () => reviewInvoiceAction(invoiceDecision.id, invoiceDecision.decision, note));
        }}
      />
    </div>
  );
}
