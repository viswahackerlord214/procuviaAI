import Link from "next/link";
import { Download } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, StatusBadge, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";
import { EvalRunnerButton } from "./eval-runner-client";

export default async function ReportsPage() {
  const ctx = await requireOrgPage();

  const [{ data: sessions }, { data: evalRuns }, { data: executions }] = await Promise.all([
    ctx.supabase.from("comparison_sessions").select("id, title, status, created_at").eq("organization_id", ctx.org.id).order("created_at", { ascending: false }).limit(10),
    ctx.supabase.from("eval_runs").select("*").eq("organization_id", ctx.org.id).order("started_at", { ascending: false }).limit(10),
    ctx.supabase.from("ai_executions").select("*").eq("organization_id", ctx.org.id).order("created_at", { ascending: false }).limit(20),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports & Engineering Quality"
        title="Reports, AI Evaluations & Execution Monitor"
        description="Download quotation comparison reports, run measured internal evaluations, and inspect every AI agent execution."
        actions={ctx.canWrite && <EvalRunnerButton />}
      />

      {/* Downloadable Comparison Reports */}
      <Card>
        <CardContent className="p-5">
          <SectionTitle>Quotation Comparison Reports</SectionTitle>
          {(sessions ?? []).length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No comparison sessions available to export yet.</p>
          ) : (
            <div className="divide-y">
              {(sessions ?? []).map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <Link href={`/quotes/${s.id}`} className="font-medium text-slate-900 hover:text-emerald-700 hover:underline">
                      {s.title}
                    </Link>
                    <div className="text-xs text-slate-500">{formatDateTime(s.created_at)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={s.status} />
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/exports/comparison/${s.id}?format=pdf`}><Download className="h-3.5 w-3.5" /> PDF</a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/exports/comparison/${s.id}?format=xlsx`}><Download className="h-3.5 w-3.5" /> Excel</a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Evaluation Framework */}
      <Card>
        <CardContent className="p-5">
          <SectionTitle>AI &amp; Engine Evaluation Runs (Measured)</SectionTitle>
          {(evalRuns ?? []).length === 0 ? (
            <p className="py-4 text-xs text-slate-500">
              No evaluation runs recorded yet. Click <strong>Run Evaluation Suite</strong> above to measure extraction, product normalization, and three-way matching accuracy.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Run Name</TableHead>
                  <TableHead>Mode / Model</TableHead>
                  <TableHead className="text-right">Passed / Total</TableHead>
                  <TableHead className="text-right">Pass Rate</TableHead>
                  <TableHead className="text-right">Avg Time</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Run Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(evalRuns ?? []).map((r) => {
                  const pct = r.total_cases > 0 ? Math.round((r.passed_cases / r.total_cases) * 100) : 0;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="font-mono text-xs">{r.model || r.mode}</TableCell>
                      <TableCell className="text-right tabular">{r.passed_cases} / {r.total_cases}</TableCell>
                      <TableCell className="text-right tabular">
                        <Badge variant={pct === 100 ? "success" : pct >= 70 ? "warning" : "danger"}>{pct}%</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular text-xs">{r.avg_duration_ms ?? 0} ms</TableCell>
                      <TableCell><StatusBadge status={r.status} /></TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateTime(r.started_at)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Agent Execution Monitor */}
      <Card>
        <CardContent className="p-5">
          <SectionTitle>Agent Execution Harness Log (Last 20)</SectionTitle>
          {(executions ?? []).length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No agent executions logged yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Agent</TableHead>
                  <TableHead>Task</TableHead>
                  <TableHead>Mode / Model</TableHead>
                  <TableHead className="text-right">Tokens</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(executions ?? []).map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-xs">{e.agent}</TableCell>
                    <TableCell className="text-xs">{e.input_summary || e.task}</TableCell>
                    <TableCell className="font-mono text-[11px] text-slate-500">{e.model || e.mode}</TableCell>
                    <TableCell className="text-right tabular text-xs">{(e.tokens_in ?? 0) + (e.tokens_out ?? 0)}</TableCell>
                    <TableCell className="text-right tabular text-xs">${Number(e.cost_usd ?? 0).toFixed(5)}</TableCell>
                    <TableCell className="text-right tabular text-xs">{e.duration_ms ?? 0} ms</TableCell>
                    <TableCell><StatusBadge status={e.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
