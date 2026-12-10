import Link from "next/link";
import { ChevronRight, Download, FileSpreadsheet, FolderKanban, Sparkles, Tag } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, EmptyState, StatusBadge, AIBadge } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { ComparisonSession } from "@/lib/types";
import { formatCurrency, formatDate, toNumber } from "@/lib/utils";
import { NewSessionButton } from "./new-session-dialog";

export default async function QuotesPage() {
  const ctx = await requireOrgPage();

  // Flat parallel queries avoid PostgREST PGRST201 ambiguity between
  // comparison_sessions.selected_quotation_id and quotations.session_id.
  const [{ data: sessions }, { data: quotes }, { data: results }, { data: projects }] = await Promise.all([
    ctx.supabase
      .from("comparison_sessions")
      .select("*")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("quotations")
      .select("id, session_id, supplier_name_raw, total_amount, status, delivery_days")
      .eq("organization_id", ctx.org.id),
    ctx.supabase
      .from("comparison_results")
      .select("id, session_id, summary, recommended_quotation_id, generated_by, created_at")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase.from("projects").select("id, name").eq("organization_id", ctx.org.id).order("name"),
  ]);

  const sessionList = (sessions ?? []) as ComparisonSession[];
  const projectOptions = (projects ?? []) as { id: string; name: string }[];

  const quotesBySession = new Map<
    string,
    { id: string; supplier_name_raw: string | null; total_amount: unknown; status: string; delivery_days: number | null }[]
  >();
  for (const q of (quotes ?? []) as {
    id: string;
    session_id: string | null;
    supplier_name_raw: string | null;
    total_amount: unknown;
    status: string;
    delivery_days: number | null;
  }[]) {
    if (!q.session_id) continue;
    const arr = quotesBySession.get(q.session_id) ?? [];
    arr.push(q);
    quotesBySession.set(q.session_id, arr);
  }

  const latestResultBySession = new Map<
    string,
    { id: string; summary: string | null; recommended_quotation_id: string | null; generated_by: string; created_at: string }
  >();
  for (const r of (results ?? []) as {
    id: string;
    session_id: string;
    summary: string | null;
    recommended_quotation_id: string | null;
    generated_by: string;
    created_at: string;
  }[]) {
    if (!latestResultBySession.has(r.session_id)) {
      latestResultBySession.set(r.session_id, r);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Quote Intelligence"
        title="Quotation Comparisons"
        description="All saved supplier quotation comparisons are preserved below for future reference. Click any box to view its full comparison, or start a new comparison."
        actions={ctx.canWrite && <NewSessionButton projects={projectOptions} />}
      />

      {sessionList.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="No quotation comparisons yet"
          description="Click New Comparison to upload and compare supplier quotations side by side."
          action={ctx.canWrite && <NewSessionButton projects={projectOptions} />}
        />
      ) : (
        <div className="space-y-3">
          {sessionList.map((s) => {
            const sessionQuotes = quotesBySession.get(s.id) ?? [];
            const latestResult = latestResultBySession.get(s.id);
            const costs = sessionQuotes.map((q) => toNumber(q.total_amount) ?? 0).filter((c) => c > 0);
            const lowestCost = costs.length > 0 ? Math.min(...costs) : null;
            const supplierNames = sessionQuotes
              .map((q) => q.supplier_name_raw)
              .filter((n): n is string => Boolean(n))
              .slice(0, 4);

            return (
              <Card key={s.id} className="transition-all hover:border-emerald-400 hover:shadow-sm">
                <CardContent className="p-5">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    {/* Left: Clickable Comparison Summary */}
                    <Link href={`/quotes/${s.id}`} className="min-w-0 flex-1 space-y-2 group">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-slate-900 group-hover:text-emerald-700">
                          {s.title}
                        </h3>
                        <StatusBadge status={s.status} />
                        {latestResult && <AIBadge mode={latestResult.generated_by} />}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        {s.category && (
                          <span className="inline-flex items-center gap-1">
                            <Tag className="h-3 w-3 text-slate-400" /> {s.category}
                          </span>
                        )}
                        {s.project && (
                          <span className="inline-flex items-center gap-1">
                            <FolderKanban className="h-3 w-3 text-slate-400" /> {s.project}
                          </span>
                        )}
                        <span>Created {formatDate(s.created_at)}</span>
                      </div>

                      {supplierNames.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {supplierNames.map((name, idx) => (
                            <Badge key={idx} variant="outline" className="text-[11px]">
                              {name}
                            </Badge>
                          ))}
                          {sessionQuotes.length > supplierNames.length && (
                            <Badge variant="outline" className="text-[11px]">
                              +{sessionQuotes.length - supplierNames.length} more
                            </Badge>
                          )}
                        </div>
                      )}

                      {latestResult?.summary && (
                        <div className="flex items-start gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-950">
                          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span className="line-clamp-2">{latestResult.summary}</span>
                        </div>
                      )}
                    </Link>

                    {/* Right: Metrics & Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
                      <div className="flex items-center gap-3 text-xs">
                        <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-center">
                          <div className="font-semibold tabular text-slate-900">{sessionQuotes.length}</div>
                          <div className="text-[10px] text-slate-500">Quotes</div>
                        </div>
                        {lowestCost !== null && (
                          <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-center">
                            <div className="font-semibold tabular text-emerald-700">
                              {formatCurrency(lowestCost, ctx.org.currency)}
                            </div>
                            <div className="text-[10px] text-slate-500">Lowest Cost</div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button variant="outline" size="sm" asChild>
                          <a href={`/api/exports/comparison/${s.id}?format=pdf`} title="Download PDF">
                            <Download className="h-3.5 w-3.5" /> PDF
                          </a>
                        </Button>
                        <Button variant="outline" size="sm" asChild>
                          <a href={`/api/exports/comparison/${s.id}?format=xlsx`} title="Download Excel">
                            <Download className="h-3.5 w-3.5" /> Excel
                          </a>
                        </Button>
                        <Button size="sm" asChild>
                          <Link href={`/quotes/${s.id}`}>
                            Open <ChevronRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
