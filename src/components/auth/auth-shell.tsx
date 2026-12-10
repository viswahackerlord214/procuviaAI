import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-sm text-slate-500">{footer}</div>}
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} Procuvia AI</p>
      </div>
      <div className="relative hidden overflow-hidden bg-navy lg:block">
        <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:32px_32px]" />
        <div className="relative flex h-full flex-col justify-between p-14 text-white">
          <div className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-400">Smarter Procurement. Better Decisions.</div>
          <div className="max-w-md">
            <p className="text-2xl font-medium leading-snug">
              From supplier quotation to reconciled invoice — one evidence-backed workflow.
            </p>
            <div className="mt-10 space-y-3 text-sm text-slate-300">
              {[
                ["Quote Intelligence", "Extract, normalize and compare quotations with explainable recommendations."],
                ["Three-way matching", "PO vs goods receipt vs invoice, computed deterministically."],
                ["SpendIQ & Supplier Intelligence", "Analytics and scorecards built only from your own records."],
              ].map(([t, d]) => (
                <div key={t} className="flex gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-3.5">
                  <div className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <div>
                    <div className="font-medium text-white">{t}</div>
                    <div className="text-slate-400">{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="text-xs text-slate-500">Tenant-isolated with Row Level Security · Human approval on every financial decision</div>
        </div>
      </div>
    </div>
  );
}
