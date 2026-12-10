import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/auth/context";
import { groupNormalizedProducts, DEFAULT_WEIGHTS } from "@/lib/services/comparison";
import type { ComparisonResult, ComparisonSession, Quotation, QuotationApproval, QuotationItem, Supplier } from "@/lib/types";
import { SessionWorkspace } from "./session-workspace";

export default async function QuoteSessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgPage();
  const { id } = await params;

  const { data: session } = await ctx.supabase
    .from("comparison_sessions")
    .select("*")
    .eq("id", id)
    .eq("organization_id", ctx.org.id)
    .maybeSingle();
  if (!session) notFound();

  const [{ data: quoteRows }, { data: results }, { data: approvals }, { data: suppliers }] = await Promise.all([
    ctx.supabase
      .from("quotations")
      .select("*, items:quotation_items(*), supplier:suppliers(name)")
      .eq("session_id", id)
      .eq("organization_id", ctx.org.id)
      .order("created_at"),
    ctx.supabase
      .from("comparison_results")
      .select("*")
      .eq("session_id", id)
      .order("created_at", { ascending: false })
      .limit(1),
    ctx.supabase
      .from("quotation_approvals")
      .select("*")
      .eq("session_id", id)
      .order("created_at", { ascending: false }),
    ctx.supabase.from("suppliers").select("id, name").eq("organization_id", ctx.org.id).order("name"),
  ]);

  const quotations = ((quoteRows ?? []) as unknown as (Quotation & { items: QuotationItem[]; supplier?: { name: string } | null })[]).map(
    (q) => ({ ...q, supplier_name: q.supplier?.name || q.supplier_name_raw || "Unknown Supplier" }),
  );
  const productMatches = groupNormalizedProducts(quotations);

  return (
    <SessionWorkspace
      session={session as ComparisonSession}
      quotations={quotations}
      productMatches={productMatches}
      latestResult={((results ?? [])[0] as ComparisonResult) ?? null}
      approvals={(approvals ?? []) as QuotationApproval[]}
      suppliers={(suppliers ?? []) as Pick<Supplier, "id" | "name">[]}
      currency={ctx.org.currency}
      canWrite={ctx.canWrite}
      defaultWeights={(session.criteria_weights as typeof DEFAULT_WEIGHTS) ?? DEFAULT_WEIGHTS}
    />
  );
}
