import { requireOrgPage } from "@/lib/auth/context";
import { ApprovalsClient } from "./approvals-client";

export default async function ApprovalsPage() {
  const ctx = await requireOrgPage();
  const orgId = ctx.org.id;

  const [
    { data: pendingPOs },
    { data: pendingSessions },
    { data: results },
    { data: pendingInvoices },
    { data: pendingReports },
    { data: suppliers },
    { data: projects },
    { data: profiles },
  ] = await Promise.all([
    ctx.supabase
      .from("purchase_orders")
      .select("id, po_number, supplier_id, project, category, order_date, expected_delivery_date, total_amount, status")
      .eq("organization_id", orgId)
      .eq("status", "pending_approval")
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("comparison_sessions")
      .select("id, title, category, project, status, created_at")
      .eq("organization_id", orgId)
      .in("status", ["ready", "clarification"])
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("comparison_results")
      .select("session_id, summary, recommended_quotation_id, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("invoices")
      .select("id, invoice_number, supplier_id, purchase_order_id, invoice_date, total_amount, disputed_amount, match_status, status")
      .eq("organization_id", orgId)
      .in("status", ["received", "under_review", "discrepancy", "on_hold", "matched"])
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("daily_site_reports")
      .select("id, project_id, report_date, submitted_by, work_completed, delays_issues, status, created_at")
      .eq("organization_id", orgId)
      .eq("status", "submitted")
      .order("report_date", { ascending: false }),
    ctx.supabase.from("suppliers").select("id, name").eq("organization_id", orgId),
    ctx.supabase.from("projects").select("id, name").eq("organization_id", orgId),
    ctx.supabase.from("profiles").select("id, full_name, email"),
  ]);

  const supplierMap: Record<string, string> = {};
  for (const s of (suppliers ?? []) as { id: string; name: string }[]) supplierMap[s.id] = s.name;

  const projectMap: Record<string, string> = {};
  for (const p of (projects ?? []) as { id: string; name: string }[]) projectMap[p.id] = p.name;

  const profileMap: Record<string, string> = {};
  for (const p of (profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]) {
    profileMap[p.id] = p.full_name || p.email || p.id.slice(0, 8);
  }

  const latestResultBySession: Record<string, { summary: string | null; recommended_quotation_id: string | null }> = {};
  for (const r of (results ?? []) as { session_id: string; summary: string | null; recommended_quotation_id: string | null }[]) {
    if (!latestResultBySession[r.session_id]) {
      latestResultBySession[r.session_id] = { summary: r.summary, recommended_quotation_id: r.recommended_quotation_id };
    }
  }

  return (
    <ApprovalsClient
      pendingPOs={(pendingPOs ?? []) as {
        id: string;
        po_number: string;
        supplier_id: string;
        project: string | null;
        category: string | null;
        order_date: string;
        expected_delivery_date: string | null;
        total_amount: unknown;
        status: string;
      }[]}
      pendingSessions={(pendingSessions ?? []) as {
        id: string;
        title: string;
        category: string | null;
        project: string | null;
        status: string;
        created_at: string;
      }[]}
      latestResultBySession={latestResultBySession}
      pendingInvoices={(pendingInvoices ?? []) as {
        id: string;
        invoice_number: string;
        supplier_id: string | null;
        purchase_order_id: string | null;
        invoice_date: string | null;
        total_amount: unknown;
        disputed_amount: unknown;
        match_status: string;
        status: string;
      }[]}
      pendingReports={(pendingReports ?? []) as {
        id: string;
        project_id: string;
        report_date: string;
        submitted_by: string | null;
        work_completed: string;
        delays_issues: string | null;
        status: string;
        created_at: string;
      }[]}
      supplierMap={supplierMap}
      projectMap={projectMap}
      profileMap={profileMap}
      currency={ctx.org.currency}
      canApprove={ctx.canWrite}
    />
  );
}
