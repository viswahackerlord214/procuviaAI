import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/auth/context";
import type { DailySiteReport, ProcurementRequest, Project, SitePhoto } from "@/lib/types";
import { ProjectWorkspace } from "./project-workspace";

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgPage();
  const { id } = await params;

  const { data: project } = await ctx.supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();

  if (!project) notFound();

  const [
    { data: requests },
    { data: sessions },
    { data: pos },
    { data: invoices },
    { data: transactions },
    { data: photos },
    { data: reports },
    { data: projectMembersRaw },
    { data: orgMembersRaw },
    { data: profiles },
  ] = await Promise.all([
    ctx.supabase.from("procurement_requests").select("*").eq("project_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("comparison_sessions").select("id, title, status, category, created_at").eq("project_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("purchase_orders").select("id, po_number, status, total_amount, expected_delivery_date, supplier:suppliers(name)").eq("project_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("invoices").select("id, invoice_number, status, match_status, total_amount, disputed_amount").eq("project_id", id).order("created_at", { ascending: false }),
    ctx.supabase.from("procurement_transactions").select("total_amount, category").eq("project_id", id),
    ctx.supabase.from("site_photos").select("*").eq("project_id", id).order("taken_at", { ascending: false }).limit(12),
    ctx.supabase.from("daily_site_reports").select("*").eq("project_id", id).order("report_date", { ascending: false }).limit(10),
    ctx.supabase.from("project_members").select("id, user_id, role").eq("project_id", id),
    ctx.supabase.from("organization_members").select("user_id").eq("organization_id", ctx.org.id),
    ctx.supabase.from("profiles").select("id, full_name, email"),
  ]);

  const profMap = new Map(((profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((p) => [p.id, p]));
  const projectMembers = ((projectMembersRaw ?? []) as { id: string; user_id: string; role: string }[]).map((pm) => ({
    ...pm,
    profile: profMap.get(pm.user_id) ?? null,
  }));
  const orgMembers = ((orgMembersRaw ?? []) as { user_id: string }[]).map((om) => ({
    ...om,
    profile: profMap.get(om.user_id) ?? null,
  }));

  return (
    <ProjectWorkspace
      project={project as Project}
      requests={(requests ?? []) as ProcurementRequest[]}
      sessions={(sessions ?? []) as { id: string; title: string; status: string; category: string | null; created_at: string }[]}
      purchaseOrders={(pos ?? []) as unknown as { id: string; po_number: string; status: string; total_amount: unknown; expected_delivery_date: string | null; supplier?: { name: string } | null }[]}
      invoices={(invoices ?? []) as { id: string; invoice_number: string; status: string; match_status: string; total_amount: unknown; disputed_amount: unknown }[]}
      transactions={(transactions ?? []) as { total_amount: unknown; category: string | null }[]}
      photos={(photos ?? []) as SitePhoto[]}
      reports={(reports ?? []) as DailySiteReport[]}
      projectMembers={(projectMembers ?? []) as unknown as { id: string; user_id: string; role: string; profile?: { full_name: string | null; email: string | null } | null }[]}
      orgMembers={(orgMembers ?? []) as unknown as { user_id: string; profile?: { full_name: string | null; email: string | null } | null }[]}
      currency={ctx.org.currency}
      canManage={ctx.isAdmin || project.project_manager_id === ctx.user.id}
    />
  );
}
