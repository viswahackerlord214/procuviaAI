import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge, Card, Skeleton } from "./card";
import { Button } from "./button";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  back,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
            <ChevronLeft className="h-3.5 w-3.5" />
            {back.label}
          </Link>
        )}
        {eyebrow && <div className="mb-1 text-xs font-medium uppercase tracking-wider text-emerald-700">{eyebrow}</div>}
        <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  trend,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: LucideIcon;
  trend?: { value: number; goodWhen?: "up" | "down" } | null;
  className?: string;
}) {
  const good = trend ? (trend.goodWhen === "up" ? trend.value >= 0 : trend.value <= 0) : true;
  return (
    <Card className={cn("p-4", className)}>
      <div className="flex items-start justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {Icon && (
          <div className="rounded-md bg-slate-50 p-1.5 text-slate-500">
            <Icon className="h-3.5 w-3.5" />
          </div>
        )}
      </div>
      <div className="mt-2 text-xl font-semibold tracking-tight text-slate-900 tabular">{value}</div>
      <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
        {trend && Number.isFinite(trend.value) && (
          <span className={cn("font-medium", good ? "text-emerald-600" : "text-red-600")}>
            {trend.value >= 0 ? "▲" : "▼"} {Math.abs(trend.value).toFixed(1)}%
          </span>
        )}
        {sub}
      </div>
    </Card>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed bg-white px-6 py-12 text-center", className)}>
      <div className="mb-3 rounded-full bg-emerald-50 p-3 text-emerald-600">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = "Something went wrong", message, action }: { title?: string; message?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50/50 px-6 py-10 text-center">
      <AlertTriangle className="mb-2 h-5 w-5 text-red-600" />
      <h3 className="text-sm font-semibold text-red-900">{title}</h3>
      {message && <p className="mt-1 max-w-md text-sm text-red-700">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingState({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Card className="space-y-3 p-5">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-8" />
        ))}
      </Card>
    </div>
  );
}

const STATUS_TONES: Record<string, "default" | "success" | "warning" | "danger" | "info" | "violet" | "outline"> = {
  draft: "outline",
  pending: "outline",
  pending_approval: "warning",
  approved: "success",
  ordered: "info",
  partially_received: "warning",
  received: "success",
  cancelled: "default",
  rejected: "danger",
  analyzing: "info",
  ready: "violet",
  clarification: "warning",
  closed: "default",
  extracting: "info",
  needs_review: "warning",
  verified: "success",
  failed: "danger",
  matched: "success",
  discrepancy: "danger",
  unmatched: "outline",
  under_review: "warning",
  on_hold: "warning",
  open: "danger",
  resolved: "success",
  waived: "default",
  succeeded: "success",
  running: "info",
  queued: "outline",
  timeout: "danger",
  completed: "success",
  active: "success",
  inactive: "default",
  blocked: "danger",
  uploaded: "outline",
  processing: "info",
  extracted: "success",
  recorded: "success",
  high: "danger",
  medium: "warning",
  low: "info",
};

export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  if (!status) return null;
  const tone = STATUS_TONES[status] ?? "default";
  return (
    <Badge variant={tone} className={className}>
      {status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}
    </Badge>
  );
}

/** Server-friendly pagination using query-string links. */
export function Pagination({
  page,
  pageSize,
  total,
  hrefFor,
}: {
  page: number;
  pageSize: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-slate-500">
      <span>
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" asChild disabled={page <= 1}>
          <Link aria-disabled={page <= 1} className={page <= 1 ? "pointer-events-none opacity-40" : ""} href={hrefFor(Math.max(1, page - 1))}>
            <ChevronLeft />
          </Link>
        </Button>
        <span className="px-2">
          Page {page} / {pages}
        </span>
        <Button variant="outline" size="icon-sm" asChild>
          <Link aria-disabled={page >= pages} className={page >= pages ? "pointer-events-none opacity-40" : ""} href={hrefFor(Math.min(pages, page + 1))}>
            <ChevronRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function AIBadge({ mode, className }: { mode: "ai" | "deterministic" | "heuristic" | "spreadsheet" | "manual" | string | null | undefined; className?: string }) {
  if (!mode) return null;
  const map: Record<string, { label: string; variant: "violet" | "outline" | "info" | "default" }> = {
    ai: { label: "AI generated", variant: "violet" },
    deterministic: { label: "Rule-based (no AI)", variant: "outline" },
    heuristic: { label: "Heuristic parse (no AI)", variant: "outline" },
    spreadsheet: { label: "Spreadsheet parse", variant: "info" },
    manual: { label: "Manual entry", variant: "default" },
  };
  const m = map[mode] ?? { label: mode, variant: "default" as const };
  return (
    <Badge variant={m.variant} className={className}>
      {m.label}
    </Badge>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-sm font-semibold text-slate-900">{children}</h2>
      {action}
    </div>
  );
}

export function KeyValue({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 truncate text-sm text-slate-800">{value ?? "—"}</dd>
    </div>
  );
}
