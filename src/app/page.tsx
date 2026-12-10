import Link from "next/link";
import { ArrowRight, BarChart3, Bot, CheckCircle2, FileSpreadsheet, ShieldCheck, ShoppingCart, Users } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/context";
import { isSupabaseConfigured } from "@/lib/env";

export default async function HomePage() {
  const cloudConfigured = isSupabaseConfigured();
  const session = await getUser();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-20 border-b bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link href="/setup">{cloudConfigured ? "Cloud Status" : "Setup / Cloud"}</Link>
            </Button>
            {session ? (
              <Button asChild size="sm">
                <Link href="/dashboard">
                  Open workspace <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/signup">Get started</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-20">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
              Smarter Procurement. Better Decisions.
            </div>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-navy sm:text-5xl">
              Procurement intelligence built on your real quotes, orders, and invoices.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600">
              Procuvia connects supplier quotation analysis, purchase order management, three-way invoice reconciliation, spend analytics, and supplier scorecards into one tenant-isolated workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {session ? (
                <Button asChild size="lg">
                  <Link href="/dashboard">
                    Go to dashboard <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg">
                    <Link href="/signup">
                      Create account <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="lg">
                    <Link href="/login">Sign in</Link>
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: FileSpreadsheet,
                title: "Quote Intelligence",
                desc: "Upload PDF, Excel, CSV, or scanned quotes. Normalize products, compare landed costs, and get explainable supplier recommendations.",
              },
              {
                icon: ShoppingCart,
                title: "Purchase Management",
                desc: "Generate POs from approved quotes, track partial deliveries with GRNs, and run deterministic three-way invoice matching.",
              },
              {
                icon: BarChart3,
                title: "SpendIQ",
                desc: "Track monthly, category, and project budgets against actual PO spend. Ask natural-language questions backed by real records.",
              },
              {
                icon: Users,
                title: "Supplier Intelligence",
                desc: "Score suppliers on on-time delivery, quality incidents, and price competitiveness with full observation counts.",
              },
            ].map((m) => (
              <div key={m.title} className="rounded-xl border bg-slate-50/40 p-5">
                <div className="mb-3 inline-flex rounded-lg bg-emerald-50 p-2 text-emerald-700">
                  <m.icon className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">{m.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{m.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 grid gap-4 rounded-xl border bg-navy p-6 text-white sm:grid-cols-3">
            {[
              { icon: ShieldCheck, title: "Row-Level Tenant Isolation", text: "Every record is scoped by organization_id with PostgreSQL RLS and role-based access." },
              { icon: CheckCircle2, title: "Deterministic Finance", text: "Totals, taxes, and three-way invoice discrepancies are computed in deterministic code, never LLM math." },
              { icon: Bot, title: "Bounded AI Execution", text: "Every AI call is logged with schema validation, retries, token cost, and source evidence." },
            ].map((f) => (
              <div key={f.title} className="flex gap-3">
                <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-sm font-medium">{f.title}</div>
                  <div className="mt-1 text-xs text-slate-300">{f.text}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t py-6 text-center text-xs text-slate-400">
        Procuvia AI · Enterprise Procurement Intelligence Platform
      </footer>
    </div>
  );
}
