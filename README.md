# PROCUVIA AI

**Smarter Procurement. Better Decisions.**

Procuvia AI is a multi-tenant, project-centric AI procurement intelligence, construction site management, and spend analytics SaaS platform built with Next.js 15, TypeScript, Tailwind CSS, Supabase (PostgreSQL + Auth + Storage + RLS), Recharts, and a resilient OpenAI-compatible AI Execution Harness (**NVIDIA Nemotron** primary with automatic **Google Gemini** fallback).

Demo Video of Application Link: https://drive.google.com/drive/folders/1ZN2vPHegfeQSD9_JlrG1bvH9bS83CZfy?usp=sharing

## Modules

1. **Projects (Project-Wise Procurement)** — Create construction and engineering projects with approved budgets, project-specific procurement requests, isolated financial tracking, and project-level member access control.
2. **SitePulse (Construction Site Manager)** — Mobile-friendly, project-wise site photograph uploads (camera capture or gallery) and chronological daily construction progress reports with manager review and comments.
3. **Quote Intelligence** — Upload supplier quotations (PDF, Excel, CSV, Image) or enter manually, extract structured fields, normalize equivalent products, compare total landed costs side-by-side, score suppliers with configurable weights, generate explainable recommendations, approve/reject with audit history, and export PDF/Excel comparison reports.
4. **Approvals Center** — Unified admin approval queue for pending Purchase Orders, Quotation recommendations, Supplier Invoices, and submitted SitePulse Daily Reports.
5. **Purchase Management** — Generate Purchase Orders from approved quotations, download PO PDFs, track partial deliveries via Goods Receipt Notes (GRNs), and run deterministic Three-Way Invoice Matching (PO vs GRN vs Invoice).
6. **SpendIQ** — Interactive Recharts spending analytics (monthly trend, category breakdown, supplier breakdown), monthly/category/project budget utilization, deterministic anomaly insights, and Natural Language SpendIQ queries.
7. **Supplier Intelligence** — Supplier directory and deterministic performance scorecards (on-time delivery %, quality defect rate, order count, observation counts).
8. **AI Procurement Copilot** — Multi-turn assistant with tool-calling against live, tenant-isolated organization records.
9. **Documents Vault, Reports & AI Evaluation Framework** — Private document storage, downloadable reports, measured internal evaluation suite, and full AI agent execution monitor.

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
7. `supabase/migrations/0007_backfill_profiles.sql`

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your Supabase credentials and AI provider keys:

```bash
cp .env.example .env.local
```

AI Provider Failover Priority (automatic):
1. **Primary — NVIDIA Nemotron**: `NVIDIA_API_KEY=...` (`NVIDIA_MODEL=nvidia/llama-3.1-nemotron-70b-instruct`)
2. **Fallback — Google Gemini**: `GEMINI_API_KEY=...` (`GEMINI_MODEL=gemini-3.5-flash-lite`)
3. **Optional — OpenAI**: `OPENAI_API_KEY=...` (`OPENAI_MODEL=gpt-4o-mini`)

Without an AI key, Procuvia runs in a clearly-labeled **deterministic / rule-based mode** and never fabricates AI output.

### 3. Run Locally
```bash
npm install
npm run dev
```

Open [http://localhost:4001](http://localhost:4001), sign up, and create your organization.

### 4. Verification & Tests
```bash
npm run test        # Unit & integration tests (finance, normalization, scoring, 3-way match)
npm run db:verify   # Verifies all SQL migrations, tenant RLS & project-level RLS on embedded Postgres
npm run build       # Production Next.js build
```

## Vercel Deployment
1. Connect the GitHub repository to Vercel.
2. Add your environment variables in **Vercel → Project Settings → Environment Variables** (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` set to your `https://...vercel.app` URL, `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`).
3. In **Supabase Dashboard → Authentication → URL Configuration**, set **Site URL** to your Vercel URL and add `https://<your-app>.vercel.app/auth/callback` under **Redirect URLs**.
4. Every subsequent `git push origin main` will automatically build and deploy to Vercel.

---

## Complete User Guide & End-to-End Application Flow

### Overall Lifecycle Flow
```text
Account & Organization Setup
  → Create Project & Assign Team Access
    → Add Suppliers & Project Procurement Requests
      → Upload & Compare Quotations (Quote Intelligence)
        → AI Recommendation & Supplier Approval (Approvals Center / Quote Intelligence)
          → Generate Purchase Order & Mark as Ordered (Purchase Management)
            → Track Partial / Full Deliveries via GRN
              → Record Supplier Invoice & Run 3-Way Match (PO vs GRN vs Invoice)
                → Analyze Spend, Budgets & Price Trends (SpendIQ)
                  → Monitor Supplier Scorecards (Supplier Intelligence)
                    → Field Photos & Daily Progress Reports (SitePulse)
                      → Query Live Data Anytime (AI Copilot)
```

---

### Step 1: Sign Up, Create Organization & Invite Team
1. Go to **`/signup`**, create your account with your full name, work email, and password.
2. On **`/onboarding`**, enter your company name, industry, country, and base currency (e.g. `INR`, `USD`). You are automatically assigned the **Admin** role.
3. To invite colleagues or manage roles, open **Settings (`/settings`)**:
   - Invite team members by email and assign an organization role: **Admin**, **Procurement Manager**, or **Viewer**.
   - Update your organization's default tax rate, tax ID/GSTIN, and your personal profile.
   - Switch between multiple organizations anytime using the **Organization Selector** in the top navigation bar.

---

### Step 2: Create Projects & Assign Project Access (`/projects`)
1. Open **Projects (`/projects`)** and click **`+ New Project`**.
2. Enter the project name, code, type (`Civil`, `Commercial`, `Infrastructure`, `Electrical`, `Residential`, `Industrial`), client name, location, start/end dates, and **Approved Budget**.
3. Open the project card (`/projects/[id]`) to access its dedicated workspace:
   - **Procurement Requests tab**: Click **`+ New Request`** to log material requirements (title, category, quantity, unit, estimated budget, needed-by date, priority) and update their status (`Open` → `In Quoting` → `Ordered` → `Fulfilled`).
   - **Team & Access tab**: Admins and Project Managers assign organization members to specific projects with project roles (`Project Manager`, `Site Engineer`, `Procurement`, `Viewer`). Row-Level Security ensures unassigned employees cannot see another project's records, photos, or reports.

---

### Step 3: Add Suppliers (`/suppliers`)
1. Open **Supplier Intelligence (`/suppliers`)** and click **`+ Add Supplier`**.
2. Enter supplier name, legal company name, contact person, email, phone, city, product categories, payment terms (e.g. `Net 30`), and tax ID.
3. The same supplier can be used across multiple projects while keeping each project's POs and spend separate.

---

### Step 4: Compare Quotations & Get AI Recommendations (`/quotes`)
1. Open **Quote Intelligence (`/quotes`)** and click **`+ New Comparison`**.
2. Give the comparison a title, select a category, and link it to your **Project**.
3. Inside the comparison workspace (`/quotes/[id]`):
   - Click **`Upload Quote File`** to upload supplier quotations in **PDF, Excel (`.xlsx`), CSV, or Image** format — Procuvia stores the original file in private storage and extracts supplier details, line items, unit prices, taxes, delivery charges, lead time, warranty, and payment terms.
   - Or click **`+ Add Manual Quote`** to enter a supplier quotation directly.
4. Review the **Side-by-Side Quotation Comparison** table:
   - Automatically highlights **Lowest** and **Highest** landed cost, **Fastest** delivery, **Free** shipping, and any **Missing** fields.
   - Below the table, **Product Normalization & Specification Matching** groups equivalent items (e.g. `TMT Steel Rod 12mm` ↔ `Reinforcement Bar 12 MM`) and flags grade or unit mismatches.
5. Adjust the **Evaluation Criteria Weights** sliders (Total Landed Cost, Specifications, Delivery Lead Time, Warranty, Payment Terms, Supplier History) and click **`Run Recommendation Engine`**.
6. Review the explainable **Supplier Recommendation & Evidence** card (advantages, disadvantages, risks, and exact quotation citations).
7. Click the green **✓ (Approve)** button on the winning supplier's row (or approve it from the **Approvals** tab).
8. Download **PDF** or **Excel** comparison reports anytime. All past comparisons remain saved as persistent cards on `/quotes` for future reference.

---

### Step 5: Generate Purchase Orders & Manage Approvals (`/approvals` & `/purchase`)
1. On the approved quotation row in `/quotes/[id]`, click the green **`Create PO`** button — Procuvia automatically creates a Purchase Order pre-filled with supplier, line items, quantities, unit prices, taxes, delivery charges, payment terms, category, and project. *(You can also create standalone POs directly via **`+ New PO`** on `/purchase`.)*
2. Open the PO (`/purchase/orders/[id]`):
   - Download a formatted **PO PDF** anytime via **`Download PDF`**.
   - Move the PO through its controlled lifecycle:
     - **`Draft`** → click **`Submit for Approval`** → **`Pending Approval`**.
     - In **`Approvals (`/approvals`)`** (or on the PO page), an Admin or Procurement Manager clicks **`Approve PO`** (or returns it to Draft / Cancels with a reason).
     - Click **`Mark as Ordered`** → status becomes **`Ordered`**, and Procuvia automatically writes the committed spend into the **SpendIQ** ledger and updates **Project Budget Utilization**.

---

### Step 6: Track Deliveries (GRN) & Reconcile Invoices (`/purchase`)
1. **Record Partial or Full Delivery**:
   - Open an `Ordered` (or `Partially Received`) PO and click **`Record Goods Receipt (GRN)`**.
   - Enter actual **Received**, **Damaged**, and **Rejected** quantities along with the receipt date and delivery note reference.
   - Procuvia updates the PO line-item progress bars and automatically transitions the PO to `Partially Received` or `Received`.
2. **Three-Way Invoice Reconciliation**:
   - On `/purchase`, click **`Record Invoice`**, link it to the PO, enter the supplier's invoice number and billed quantities/prices, and click **`Save & Reconcile`**.
   - Procuvia's deterministic Three-Way Matching engine compares **PO vs GRN vs Invoice** and immediately flags any quantity mismatch, unreceived quantity overbilling (e.g., PO 100, GRN 90, Invoice 100), unit price mismatch, tax mismatch, unexpected delivery/other charges, missing GRN, or duplicate invoice — calculating the exact **Disputed Amount**.
   - Open the invoice (`/purchase/invoices/[id]`) or review it from **`/approvals`** to **Resolve** discrepancies with notes and **Approve**, **Hold**, or **Reject** the invoice.

---

### Step 7: SitePulse — Field Photos & Daily Progress Reports (`/sitepulse`)
1. Open **SitePulse (`/sitepulse`)** to see rectangular cards for each project you have access to.
   - Organization Admins can click **`Access`** on any project box to grant or revoke member access (`Project Manager`, `Site Engineer`, `Procurement`, `Viewer`).
2. Click any project box to open that project's dedicated SitePulse workspace (mobile-friendly for site engineers):
   - **Upload Site Photos**: Tap **`Upload Site Photos`**, capture directly from a mobile phone camera or choose multiple photos from the gallery, pick a work category (`Civil`, `Structural`, `Electrical`, `Plumbing`, `Finishing`, `Mechanical`, `Safety`, `Other`), add a caption and optional milestone, and upload. Browse chronologically, filter by category/date/uploader, and tap any photo for a full-screen lightbox view.
   - **Submit Daily Report**: Tap **`Submit Daily Report`**, choose the date, fill in work completed today, work in progress, next-day plan, delays/issues, and remarks, attach supporting photos from the project gallery, and **Save Draft** or **Submit Report**.
   - **Manager Review**: Project Managers and Admins review submitted reports (inside SitePulse or from **`/approvals`**), add comments, and click **`Mark Reviewed`**.

---

### Step 8: SpendIQ Analytics & Supplier Scorecards (`/spendiq` & `/suppliers`)
- **SpendIQ (`/spendiq`)**:
  - View live KPIs (Total Spend, This Month with MoM trend, YTD Spend, Average Order Value), **Monthly Spending Trend** bar chart, and **Spending by Category** pie chart.
  - Click **`+ New Budget`** to create Monthly, Category, or Project budgets with alert thresholds and live utilization progress bars.
  - Review deterministic **Cost & Risk Insights** (unit price increases, supplier concentration, budget warnings).
  - Use **Ask SpendIQ** to ask natural-language questions grounded strictly in your organization's real transactions.
- **Supplier Intelligence (`/suppliers/[id]`)**:
  - Click any supplier to inspect their deterministic scorecard: **Overall Score** (with observation count), **On-Time Delivery %**, **Quality Issue Rate**, **Total Procurement Value**, risk signals, and full PO history.

---

### Step 9: AI Procurement Copilot, Documents & Reports (`/copilot`, `/documents`, `/reports`)
- **AI Copilot (`/copilot`)**: Ask multi-turn questions about your live procurement data (*"Compare our latest steel quotations"*, *"Find invoices with quantity discrepancies"*, *"Show delayed purchase orders"*, *"Which supplier has the best delivery record?"*). Every answer executes tenant-scoped tools and displays the exact tool calls used.
- **Documents (`/documents`)**: Central private vault of all uploaded quotation and procurement files with status and size.
- **Reports (`/reports`)**: Export PDF/Excel quotation comparison reports, click **`Run Evaluation Suite`** to run measured accuracy checks on extraction, normalization, and 3-way matching, and inspect the **Agent Execution Harness Log** (showing model used, primary/fallback status, tokens, cost, and latency).
