import Link from "next/link";
import { FolderKanban, MapPin, Building2, Wallet } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, StatCard, EmptyState, StatusBadge } from "@/components/ui/blocks";
import { Card, CardContent, Badge, Progress } from "@/components/ui/card";
import type { Project } from "@/lib/types";
import { formatCurrency, formatDate, titleCase, toNumber } from "@/lib/utils";
import { NewProjectButton } from "./new-project-dialog";

export default async function ProjectsPage() {
  const ctx = await requireOrgPage();

  const [{ data: projects }, { data: pos }, { data: requests }, { data: transactions }, { data: orgMembers }, { data: profiles }] = await Promise.all([
    ctx.supabase.from("projects").select("*").eq("organization_id", ctx.org.id).order("created_at", { ascending: false }),
    ctx.supabase.from("purchase_orders").select("id, project_id, status, total_amount").eq("organization_id", ctx.org.id),
    ctx.supabase.from("procurement_requests").select("id, project_id, status").eq("organization_id", ctx.org.id),
    ctx.supabase.from("procurement_transactions").select("project_id, total_amount").eq("organization_id", ctx.org.id),
    ctx.supabase.from("organization_members").select("user_id").eq("organization_id", ctx.org.id),
    ctx.supabase.from("profiles").select("id, full_name, email"),
  ]);

  const profMap = new Map(((profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((p) => [p.id, p]));
  const projectList = (projects ?? []) as Project[];
  const spendByProject = new Map<string, number>();
  for (const tx of transactions ?? []) {
    if (!tx.project_id) continue;
    spendByProject.set(tx.project_id, (spendByProject.get(tx.project_id) ?? 0) + (toNumber(tx.total_amount) ?? 0));
  }

  const totalBudget = projectList.reduce((s, p) => s + (toNumber(p.approved_budget) ?? 0), 0);
  const totalProjectSpend = Array.from(spendByProject.values()).reduce((s, v) => s + v, 0);
  const activeCount = projectList.filter((p) => p.status === "active").length;
  const openRequests = (requests ?? []).filter((r) => r.status === "open" || r.status === "in_quoting").length;

  const memberOptions = ((orgMembers ?? []) as { user_id: string }[]).map((m) => {
    const p = profMap.get(m.user_id);
    return {
      id: m.user_id,
      label: p?.full_name || p?.email || m.user_id.slice(0, 8),
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Project-Wise Procurement"
        title="Projects"
        description="Manage construction and engineering projects with isolated budgets, procurement requests, orders, expenses, and SitePulse field updates."
        actions={ctx.canWrite && <NewProjectButton members={memberOptions} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Projects" value={projectList.length} sub={`${activeCount} active`} icon={FolderKanban} />
        <StatCard label="Combined Approved Budget" value={formatCurrency(totalBudget, ctx.org.currency)} icon={Wallet} />
        <StatCard
          label="Project Procurement Spend"
          value={formatCurrency(totalProjectSpend, ctx.org.currency)}
          sub={totalBudget > 0 ? `${Math.round((totalProjectSpend / totalBudget) * 100)}% of combined budget` : "No budget set"}
        />
        <StatCard label="Pending Procurement Requests" value={openRequests} sub="Open or in quoting" />
      </div>

      {projectList.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="Create your first construction or engineering project to track budgets, procurement, site photos, and daily progress reports."
          action={ctx.canWrite && <NewProjectButton members={memberOptions} />}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projectList.map((p) => {
            const budget = toNumber(p.approved_budget) ?? 0;
            const spent = spendByProject.get(p.id) ?? 0;
            const pct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
            const poCount = (pos ?? []).filter((o) => o.project_id === p.id && o.status !== "cancelled").length;
            const reqCount = (requests ?? []).filter((r) => r.project_id === p.id && (r.status === "open" || r.status === "in_quoting")).length;

            return (
              <Link key={p.id} href={`/projects/${p.id}`} className="block group">
                <Card className="h-full transition-colors group-hover:border-emerald-300">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-emerald-700">{p.name}</h3>
                          {p.code && <Badge variant="outline" className="font-mono text-[10px]">{p.code}</Badge>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><Building2 className="h-3 w-3" /> {titleCase(p.project_type)}</span>
                          {p.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {p.location}</span>}
                        </div>
                      </div>
                      <StatusBadge status={p.status} />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">Budget utilization</span>
                        <span className="font-semibold tabular text-slate-900">{pct}%</span>
                      </div>
                      <Progress value={Math.min(100, pct)} tone={pct > 100 ? "danger" : pct >= 80 ? "warning" : "default"} />
                      <div className="flex justify-between text-[11px] text-slate-500 tabular">
                        <span>Spent: {formatCurrency(spent, ctx.org.currency)}</span>
                        <span>Budget: {formatCurrency(budget, ctx.org.currency)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t pt-3 text-xs text-slate-500">
                      <span>{poCount} PO(s) · {reqCount} pending req</span>
                      <span>{p.start_date ? formatDate(p.start_date) : "No start date"}</span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
