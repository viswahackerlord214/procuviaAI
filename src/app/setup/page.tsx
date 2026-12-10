import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Database, KeyRound, Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { aiConfig, isAIConfigured, isSupabaseConfigured } from "@/lib/env";

export default function SetupPage() {
  const sbOk = isSupabaseConfigured();
  const aiOk = isAIConfigured();
  const ai = aiConfig();

  return (
    <div className="min-h-screen bg-background px-6 py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/">Landing Page</Link>
            </Button>
            <Button asChild size="sm">
              <Link href={sbOk ? "/dashboard" : "/signup"}>
                {sbOk ? "Open workspace" : "Create account"} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Workspace Configuration</h1>
          <p className="mt-1 text-sm text-slate-500">
            {sbOk
              ? "Connected to Supabase Cloud."
              : "Running on persistent Embedded PostgreSQL (PGlite) with full SQL migrations and Row Level Security. You can use the entire app right now, or connect Supabase Cloud anytime below."}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-emerald-600" /> Database &amp; Auth
                </CardTitle>
                <Badge variant={sbOk ? "success" : "info"}>{sbOk ? "Supabase Cloud" : "Embedded PostgreSQL"}</Badge>
              </div>
              <CardDescription>PostgreSQL, Auth, Storage, and Row Level Security.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                {sbOk ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Circle className="h-3.5 w-3.5 text-slate-300" />}
                <code>NEXT_PUBLIC_SUPABASE_URL</code>
              </div>
              <div className="flex items-center gap-2">
                {sbOk ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Circle className="h-3.5 w-3.5 text-slate-300" />}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-600" /> AI Engine
                </CardTitle>
                <Badge variant={aiOk ? "success" : "outline"}>{aiOk ? `${ai.provider} · ${ai.model}` : "Deterministic mode"}</Badge>
              </div>
              <CardDescription>Supports Google Gemini, NVIDIA Nemotron, or OpenAI.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-slate-600">
              <p>Without an API key, Procuvia runs in clearly-labeled deterministic / heuristic mode and never fabricates AI output.</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-600" /> Connect Supabase Cloud &amp; AI Provider (Optional)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-slate-700">
            <div>
              <p className="font-medium text-slate-900">1. Run SQL migrations in Supabase</p>
              <p className="mt-1 text-xs text-slate-500">
                Open your Supabase project → SQL Editor, and execute the four files in <code>supabase/migrations/</code> in numeric order:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs text-slate-600">
                <li>0001_core_tenancy.sql</li>
                <li>0002_procurement_domain.sql</li>
                <li>0003_ai_audit_notifications.sql</li>
                <li>0004_rls_storage_operations.sql</li>
              </ul>
            </div>

            <div>
              <p className="font-medium text-slate-900">2. Create <code>.env.local</code></p>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-navy p-3.5 font-mono text-xs text-slate-100">{`NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_SITE_URL=http://localhost:4000

# Pick ONE AI provider (optional):
GEMINI_API_KEY=your-gemini-key
# OR
NVIDIA_API_KEY=nvapi-your-nvidia-key
# OR
OPENAI_API_KEY=sk-your-openai-key`}</pre>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
