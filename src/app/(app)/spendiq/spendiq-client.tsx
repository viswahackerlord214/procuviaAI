"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, BarChart3, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { PageHeader, StatCard, EmptyState, AIBadge } from "@/components/ui/blocks";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Badge, Progress } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import type { SpendAnalyticsSummary } from "@/lib/services/analytics";
import { formatCurrency } from "@/lib/utils";
import { askSpendIQAction, createBudgetAction, deleteBudgetAction } from "@/lib/actions/budgets";

const COLORS = ["#059669", "#0ea5e9", "#6366f1", "#f59e0b", "#ef4444", "#14b8a6"];

export function SpendIQClient({
  analytics,
  currency,
  canWrite,
}: {
  analytics: SpendAnalyticsSummary;
  currency: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [question, setQuestion] = React.useState("");
  const [asking, setAsking] = React.useState(false);
  const [answer, setAnswer] = React.useState<{ text: string; mode: string } | null>(null);

  async function handleAsk(qText?: string) {
    const q = (qText ?? question).trim();
    if (!q) return;
    setQuestion(q);
    setAsking(true);
    try {
      const res = await askSpendIQAction(q);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAnswer({ text: res.data.answer, mode: res.data.mode });
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="SpendIQ"
        title="Procurement Spend Analytics & Budgets"
        description="Interactive expenditure analytics, budget utilization, price trends, and evidence-backed cost insights from your real records."
        actions={canWrite && <NewBudgetDialog />}
      />

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Recorded Spend" value={formatCurrency(analytics.totalSpend, currency)} icon={BarChart3} />
        <StatCard
          label="This Month"
          value={formatCurrency(analytics.monthlySpend, currency)}
          trend={analytics.momChangePct !== null ? { value: analytics.momChangePct, goodWhen: "down" } : null}
          sub="vs previous month"
        />
        <StatCard label="Year-to-Date Spend" value={formatCurrency(analytics.yearlySpend, currency)} />
        <StatCard
          label="Average Order Value"
          value={formatCurrency(analytics.avgOrderValue, currency)}
          sub={`Across ${analytics.totalOrders} active PO(s)`}
        />
      </div>

      {/* Natural Language Query */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-600" /> Ask SpendIQ
          </CardTitle>
          <CardDescription>Query your organization&apos;s actual procurement spend in plain English.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="flex gap-2"
          >
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Which category consumes the most budget? What products increased in price?"
            />
            <Button type="submit" loading={asking}>
              <Send className="h-4 w-4" /> Ask
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {[
              "Which category consumes the most budget?",
              "Which supplier received the highest payments?",
              "What products have increased in price?",
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => handleAsk(sample)}
                className="rounded-full border bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
              >
                {sample}
              </button>
            ))}
          </div>
          {answer && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 text-sm text-slate-800">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-900">SpendIQ Answer</span>
                <AIBadge mode={answer.mode} />
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed">{answer.text}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Charts */}
      {analytics.monthlyTrend.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No spend transactions yet"
          description="Place a purchase order to start populating SpendIQ analytics and charts."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Monthly Spending Trend</CardTitle>
              <CardDescription>Actual recorded expenditure by month.</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => formatCurrency(Number(v), currency)} />
                  <Bar dataKey="spend" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Spending by Category</CardTitle>
              <CardDescription>Distribution across procurement categories.</CardDescription>
            </CardHeader>
            <CardContent className="h-72 flex items-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={analytics.byCategory} dataKey="spend" nameKey="category" cx="50%" cy="50%" outerRadius={90} label={(e) => `${e.name ?? ""} (${Math.round((e.percent ?? 0) * 100)}%)`}>
                    {analytics.byCategory.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatCurrency(Number(v), currency)} />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Budgets & Insights */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Budget Utilization ({analytics.budgetUtilization.length})</CardTitle>
            <CardDescription>Monthly, category, and project budgets vs actual recorded spend.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {analytics.budgetUtilization.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No budgets configured yet.</p>
            ) : (
              analytics.budgetUtilization.map((b) => (
                <div key={b.id} className="space-y-1.5 rounded-lg border p-3">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{b.name}</span>
                      <span className="ml-2 text-slate-400">{b.period_start} → {b.period_end}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={b.status === "overrun" ? "danger" : b.status === "warning" ? "warning" : "success"}>
                        {b.utilizationPct}%
                      </Badge>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteBudgetAction(b.id);
                            if (!res.ok) toast.error(res.error);
                            else {
                              toast.success("Budget removed");
                              router.refresh();
                            }
                          }}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <Progress value={Math.min(100, b.utilizationPct)} tone={b.status === "overrun" ? "danger" : b.status === "warning" ? "warning" : "default"} />
                  <div className="flex justify-between text-[11px] text-slate-500 tabular">
                    <span>Spent: {formatCurrency(b.actualSpend, currency)}</span>
                    <span>Budget: {formatCurrency(b.budgetAmount, currency)}</span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Evidence-Based Cost &amp; Risk Insights</CardTitle>
            <CardDescription>Detected deterministically from price trends, spend concentration, and budgets.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {analytics.insights.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No anomalies or cost-saving alerts detected yet.</p>
            ) : (
              analytics.insights.map((ins, i) => (
                <div key={i} className="rounded-lg border p-3 text-xs space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <AlertTriangle className={ins.severity === "high" ? "h-3.5 w-3.5 text-red-600" : "h-3.5 w-3.5 text-amber-600"} />
                    {ins.title}
                  </div>
                  <p className="text-slate-600">{ins.evidence}</p>
                  {ins.estimatedSavingsNote && <p className="text-emerald-700 font-medium">{ins.estimatedSavingsNote}</p>}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function NewBudgetDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<"monthly" | "category" | "project">("category");
  const [category, setCategory] = React.useState("Steel");
  const [project, setProject] = React.useState("");
  const [start, setStart] = React.useState("2026-10-01");
  const [end, setEnd] = React.useState("2026-12-31");
  const [amount, setAmount] = React.useState("500000");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createBudgetAction({
        name,
        budget_type: type,
        category: type === "category" ? category : null,
        project: type === "project" ? project : null,
        period_start: start,
        period_end: end,
        amount: Number(amount) || 0,
        alert_threshold_pct: 80,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Budget created");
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
          <Plus className="h-3.5 w-3.5" /> New Budget
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Create Budget</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Budget Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Q4 Steel Budget" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Budget Type">
              <NativeSelect value={type} onChange={(e) => setType(e.target.value as "monthly" | "category" | "project")}>
                <option value="monthly">Monthly (Org-wide)</option>
                <option value="category">Category</option>
                <option value="project">Project</option>
              </NativeSelect>
            </Field>
            <Field label="Budget Amount" required>
              <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </Field>
          </div>
          {type === "category" && (
            <Field label="Category" required>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} required />
            </Field>
          )}
          {type === "project" && (
            <Field label="Project" required>
              <Input value={project} onChange={(e) => setProject(e.target.value)} required />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Period Start" required>
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
            </Field>
            <Field label="Period End" required>
              <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Save Budget</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
