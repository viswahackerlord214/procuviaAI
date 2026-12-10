# PROCUVIA AI

**Smarter Procurement. Better Decisions.**

Procuvia AI is a multi-tenant, AI-powered procurement intelligence and management SaaS platform built with Next.js 15, TypeScript, Tailwind CSS, Supabase (PostgreSQL + Auth + Storage + RLS), Recharts, and an OpenAI-compatible AI Execution Harness (supporting **Google Gemini**, **NVIDIA Nemotron**, or **OpenAI**).

## Modules

1. **Quote Intelligence** — Upload supplier quotations (PDF, Excel, CSV, Image), extract structured fields, normalize equivalent products, compare total landed costs side-by-side, score suppliers with configurable weights, generate explainable recommendations, approve/reject with audit history, and export PDF/Excel comparison reports.
2. **Purchase Management** — Generate Purchase Orders from approved quotations, download PO PDFs, track partial deliveries via Goods Receipt Notes (GRNs), and run deterministic Three-Way Invoice Matching (PO vs GRN vs Invoice).
3. **SpendIQ** — Interactive Recharts spending analytics (monthly trend, category breakdown, supplier breakdown), monthly/category/project budget utilization, deterministic anomaly insights, and Natural Language SpendIQ queries.
4. **Supplier Intelligence** — Supplier directory and deterministic performance scorecards (on-time delivery %, quality defect rate, order count, observation counts).
5. **AI Procurement Copilot** — Multi-turn assistant with tool-calling against live, tenant-isolated organization records.
6. **AI Evaluation Framework & Execution Monitor** — Run measured evaluations on extraction, product normalization, and three-way reconciliation, and inspect every agent execution.

---

## Setup Instructions

### 1. Run SQL Migrations in Supabase
Open your Supabase project → **SQL Editor**, and execute the migration files in `supabase/migrations/` in numeric order:
1. `supabase/migrations/0001_core_tenancy.sql`
2. `supabase/migrations/0002_procurement_domain.sql`
3. `supabase/migrations/0003_ai_audit_notifications.sql`
4. `supabase/migrations/0004_rls_storage_operations.sql`
5. `supabase/migrations/0005_grants.sql`
6. `supabase/migrations/0006_projects_sitepulse.sql`

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase credentials and optional AI key:

```bash
cp .env.example .env.local
```

Supported AI providers (configure **one**):
- **Google Gemini**: `GEMINI_API_KEY=...` (optional `GEMINI_MODEL=gemini-2.5-flash`)
- **NVIDIA Nemotron**: `NVIDIA_API_KEY=...` (optional `NVIDIA_MODEL=nvidia/llama-3.1-nemotron-70b-instruct`)
- **OpenAI**: `OPENAI_API_KEY=...` (optional `OPENAI_MODEL=gpt-4o-mini`)

Without an AI key, Procuvia runs in a clearly-labeled **deterministic / rule-based mode** and never fabricates AI output.

### 3. Run Locally
```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), sign up, create an organization, and optionally click **Load BuildCore Demo** on the Overview page to populate the full BuildCore Constructions scenario.

### 4. Verification & Tests
```bash
npm run test        # Unit tests (finance, normalization, scoring, 3-way match)
npm run db:verify   # Verifies all 4 SQL migrations & RLS policies on embedded Postgres
npm run build       # Production Next.js build
```

## Vercel Deployment
Connect the repository to Vercel, add the environment variables from `.env.example`, and deploy.
