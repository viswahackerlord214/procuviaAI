-- =============================================================================
-- PROCUVIA AI — Migration 0002: Procurement domain schema
-- Suppliers, documents, products, quotations, comparisons, purchase orders,
-- goods receipts, invoices, reconciliation, budgets, spend ledger.
--
-- Tenant integrity: every org-owned row carries organization_id, and child
-- rows reference parents through composite (id, organization_id) foreign keys
-- so a child can never point at another tenant's parent.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------
create table if not exists public.suppliers (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 200),
  company_name     text,
  contact_person   text,
  email            text,
  phone            text,
  address          text,
  city             text,
  country          text,
  categories       text[] not null default '{}',
  tax_id           text,
  payment_terms    text,
  notes            text,
  status           text not null default 'active' check (status in ('active','inactive','blocked')),
  is_demo          boolean not null default false,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);
create index if not exists idx_suppliers_org on public.suppliers(organization_id);
create index if not exists idx_suppliers_org_name on public.suppliers(organization_id, lower(name));
create trigger trg_suppliers_updated before update on public.suppliers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Documents (central registry of uploaded files in Storage)
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  storage_path     text not null,
  file_name        text not null,
  mime_type        text not null,
  size_bytes       bigint not null check (size_bytes >= 0 and size_bytes <= 20971520),
  sha256           text,
  doc_type         text not null default 'other' check (doc_type in ('quotation','invoice','grn','supplier','purchase_order','report','other')),
  status           text not null default 'uploaded' check (status in ('uploaded','processing','extracted','needs_review','failed')),
  extracted_text   text,
  extraction       jsonb,
  error            text,
  is_demo          boolean not null default false,
  uploaded_by      uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);
create index if not exists idx_documents_org on public.documents(organization_id, created_at desc);
create index if not exists idx_documents_sha on public.documents(organization_id, sha256);
create trigger trg_documents_updated before update on public.documents
  for each row execute function public.set_updated_at();

create table if not exists public.supplier_documents (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  supplier_id      uuid not null,
  document_id      uuid not null,
  label            text,
  created_at       timestamptz not null default now(),
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete cascade,
  foreign key (document_id, organization_id) references public.documents(id, organization_id) on delete cascade,
  unique (supplier_id, document_id)
);

-- ---------------------------------------------------------------------------
-- Product catalog (used for normalization & price trends)
-- ---------------------------------------------------------------------------
create table if not exists public.products (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  normalized_key   text not null,
  category         text,
  unit             text,
  specs            jsonb not null default '{}',
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, normalized_key)
);

-- ---------------------------------------------------------------------------
-- Comparison sessions & quotations
-- ---------------------------------------------------------------------------
create table if not exists public.comparison_sessions (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  title                  text not null check (char_length(title) between 2 and 200),
  description            text,
  category               text,
  project                text,
  status                 text not null default 'draft' check (status in ('draft','analyzing','ready','approved','rejected','clarification','closed')),
  criteria_weights       jsonb not null default '{"cost":40,"specs":15,"delivery":15,"warranty":10,"payment":10,"history":10}',
  selected_quotation_id  uuid,
  decided_by             uuid references auth.users(id) on delete set null,
  decided_at             timestamptz,
  is_demo                boolean not null default false,
  created_by             uuid references auth.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (id, organization_id)
);
create index if not exists idx_sessions_org on public.comparison_sessions(organization_id, created_at desc);
create trigger trg_sessions_updated before update on public.comparison_sessions
  for each row execute function public.set_updated_at();

create table if not exists public.quotations (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  session_id             uuid,
  supplier_id            uuid,
  document_id            uuid,
  supplier_name_raw      text,
  supplier_contact       jsonb not null default '{}',
  quotation_number       text,
  quotation_date         date,
  currency               text not null default 'INR',
  subtotal               numeric(14,2),
  discount_total         numeric(14,2),
  tax_total              numeric(14,2),
  delivery_charges       numeric(14,2),
  other_charges          numeric(14,2),
  total_amount           numeric(14,2),
  delivery_days          integer check (delivery_days is null or delivery_days >= 0),
  delivery_timeline      text,
  warranty               text,
  warranty_months        integer check (warranty_months is null or warranty_months >= 0),
  payment_terms          text,
  payment_days           integer check (payment_days is null or payment_days >= 0),
  validity_text          text,
  validity_date          date,
  status                 text not null default 'pending' check (status in ('pending','extracting','needs_review','verified','approved','rejected','failed')),
  extraction_method      text check (extraction_method in ('ai','heuristic','spreadsheet','manual')),
  extraction_confidence  numeric(4,3),
  field_flags            jsonb not null default '{}',
  source_refs            jsonb not null default '{}',
  notes                  text,
  is_demo                boolean not null default false,
  created_by             uuid references auth.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (session_id, organization_id) references public.comparison_sessions(id, organization_id) on delete cascade,
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete set null (supplier_id),
  foreign key (document_id, organization_id) references public.documents(id, organization_id) on delete set null (document_id)
);
create index if not exists idx_quotations_org on public.quotations(organization_id, created_at desc);
create index if not exists idx_quotations_session on public.quotations(session_id);
create index if not exists idx_quotations_supplier on public.quotations(supplier_id);
create trigger trg_quotations_updated before update on public.quotations
  for each row execute function public.set_updated_at();

alter table public.comparison_sessions
  add constraint fk_sessions_selected_quote
  foreign key (selected_quotation_id, organization_id) references public.quotations(id, organization_id) on delete set null (selected_quotation_id);

create table if not exists public.quotation_items (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  quotation_id     uuid not null,
  line_no          integer not null default 1,
  product_id       uuid,
  product_name     text not null,
  description      text,
  normalized_key   text,
  specs            jsonb not null default '{}',
  quantity         numeric(14,3),
  unit             text,
  unit_price       numeric(14,2),
  discount_pct     numeric(6,3) default 0,
  discount_amount  numeric(14,2) default 0,
  tax_pct          numeric(6,3),
  line_total       numeric(14,2),
  source_ref       text,
  flags            jsonb not null default '{}',
  created_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (quotation_id, organization_id) references public.quotations(id, organization_id) on delete cascade,
  foreign key (product_id, organization_id) references public.products(id, organization_id) on delete set null (product_id)
);
create index if not exists idx_quote_items_quote on public.quotation_items(quotation_id);

create table if not exists public.comparison_results (
  id                        uuid primary key default gen_random_uuid(),
  organization_id           uuid not null references public.organizations(id) on delete cascade,
  session_id                uuid not null,
  execution_id              uuid,
  weights                   jsonb not null,
  scores                    jsonb not null default '[]',
  product_matches           jsonb not null default '[]',
  recommended_quotation_id  uuid,
  recommended_supplier_id   uuid,
  summary                   text,
  explanation               text,
  advantages                jsonb not null default '[]',
  disadvantages             jsonb not null default '[]',
  risks                     jsonb not null default '[]',
  evidence                  jsonb not null default '[]',
  generated_by              text not null default 'deterministic' check (generated_by in ('ai','deterministic')),
  model                     text,
  created_by                uuid references auth.users(id) on delete set null,
  created_at                timestamptz not null default now(),
  foreign key (session_id, organization_id) references public.comparison_sessions(id, organization_id) on delete cascade,
  foreign key (recommended_quotation_id, organization_id) references public.quotations(id, organization_id) on delete set null (recommended_quotation_id)
);
create index if not exists idx_comparison_results_session on public.comparison_results(session_id, created_at desc);

create table if not exists public.quotation_approvals (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  session_id       uuid not null,
  quotation_id     uuid,
  action           text not null check (action in ('select','approve','reject','request_clarification','comment','reopen')),
  comment          text,
  actor_id         uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (session_id, organization_id) references public.comparison_sessions(id, organization_id) on delete cascade,
  foreign key (quotation_id, organization_id) references public.quotations(id, organization_id) on delete set null (quotation_id)
);
create index if not exists idx_quote_approvals_session on public.quotation_approvals(session_id, created_at);

-- ---------------------------------------------------------------------------
-- Purchase orders
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.po_status as enum ('draft','pending_approval','approved','ordered','partially_received','received','cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.purchase_orders (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references public.organizations(id) on delete cascade,
  po_number               text not null,
  supplier_id             uuid not null,
  quotation_id            uuid,
  session_id              uuid,
  status                  public.po_status not null default 'draft',
  order_date              date not null default current_date,
  expected_delivery_date  date,
  delivery_address        text,
  payment_terms           text,
  currency                text not null default 'INR',
  category                text,
  project                 text,
  subtotal                numeric(14,2) not null default 0,
  discount_total          numeric(14,2) not null default 0,
  tax_total               numeric(14,2) not null default 0,
  delivery_charges        numeric(14,2) not null default 0,
  other_charges           numeric(14,2) not null default 0,
  total_amount            numeric(14,2) not null default 0,
  notes                   text,
  approved_by             uuid references auth.users(id) on delete set null,
  approved_at             timestamptz,
  ordered_at              timestamptz,
  cancelled_at            timestamptz,
  cancel_reason           text,
  is_demo                 boolean not null default false,
  created_by              uuid references auth.users(id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, po_number),
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete restrict,
  foreign key (quotation_id, organization_id) references public.quotations(id, organization_id) on delete set null (quotation_id),
  foreign key (session_id, organization_id) references public.comparison_sessions(id, organization_id) on delete set null (session_id)
);
create index if not exists idx_po_org on public.purchase_orders(organization_id, created_at desc);
create index if not exists idx_po_supplier on public.purchase_orders(supplier_id);
create index if not exists idx_po_status on public.purchase_orders(organization_id, status);
create trigger trg_po_updated before update on public.purchase_orders
  for each row execute function public.set_updated_at();

create table if not exists public.purchase_order_items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  purchase_order_id uuid not null,
  line_no           integer not null default 1,
  product_id        uuid,
  quotation_item_id uuid,
  product_name      text not null,
  description       text,
  quantity          numeric(14,3) not null check (quantity > 0),
  unit              text,
  unit_price        numeric(14,2) not null check (unit_price >= 0),
  discount_pct      numeric(6,3) not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  tax_pct           numeric(6,3) not null default 0 check (tax_pct >= 0 and tax_pct <= 100),
  line_subtotal     numeric(14,2) not null default 0,
  tax_amount        numeric(14,2) not null default 0,
  line_total        numeric(14,2) not null default 0,
  received_qty      numeric(14,3) not null default 0,
  accepted_qty      numeric(14,3) not null default 0,
  rejected_qty      numeric(14,3) not null default 0,
  damaged_qty       numeric(14,3) not null default 0,
  created_at        timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (purchase_order_id, organization_id) references public.purchase_orders(id, organization_id) on delete cascade,
  foreign key (product_id, organization_id) references public.products(id, organization_id) on delete set null (product_id)
);
create index if not exists idx_po_items_po on public.purchase_order_items(purchase_order_id);

create table if not exists public.purchase_order_events (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  purchase_order_id uuid not null,
  from_status       public.po_status,
  to_status         public.po_status not null,
  comment           text,
  actor_id          uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  foreign key (purchase_order_id, organization_id) references public.purchase_orders(id, organization_id) on delete cascade
);
create index if not exists idx_po_events_po on public.purchase_order_events(purchase_order_id, created_at);

-- ---------------------------------------------------------------------------
-- Goods receipts (GRN)
-- ---------------------------------------------------------------------------
create table if not exists public.goods_receipts (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  grn_number        text not null,
  purchase_order_id uuid not null,
  supplier_id       uuid not null,
  receipt_date      date not null default current_date,
  delivery_note_ref text,
  notes             text,
  document_id       uuid,
  status            text not null default 'recorded' check (status in ('recorded','cancelled')),
  is_demo           boolean not null default false,
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, grn_number),
  foreign key (purchase_order_id, organization_id) references public.purchase_orders(id, organization_id) on delete restrict,
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete restrict,
  foreign key (document_id, organization_id) references public.documents(id, organization_id) on delete set null (document_id)
);
create index if not exists idx_grn_po on public.goods_receipts(purchase_order_id);
create index if not exists idx_grn_org on public.goods_receipts(organization_id, receipt_date desc);

create table if not exists public.goods_receipt_items (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations(id) on delete cascade,
  goods_receipt_id      uuid not null,
  purchase_order_item_id uuid not null,
  quantity_received     numeric(14,3) not null check (quantity_received >= 0),
  quantity_damaged      numeric(14,3) not null default 0 check (quantity_damaged >= 0),
  quantity_rejected     numeric(14,3) not null default 0 check (quantity_rejected >= 0),
  quantity_accepted     numeric(14,3) generated always as (quantity_received - quantity_damaged - quantity_rejected) stored,
  notes                 text,
  created_at            timestamptz not null default now(),
  check (quantity_damaged + quantity_rejected <= quantity_received),
  foreign key (goods_receipt_id, organization_id) references public.goods_receipts(id, organization_id) on delete cascade,
  foreign key (purchase_order_item_id, organization_id) references public.purchase_order_items(id, organization_id) on delete restrict
);
create index if not exists idx_grn_items_grn on public.goods_receipt_items(goods_receipt_id);
create index if not exists idx_grn_items_poi on public.goods_receipt_items(purchase_order_item_id);

-- ---------------------------------------------------------------------------
-- Invoices & reconciliation
-- ---------------------------------------------------------------------------
create table if not exists public.invoices (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  invoice_number     text not null,
  supplier_id        uuid,
  purchase_order_id  uuid,
  document_id        uuid,
  invoice_date       date,
  due_date           date,
  currency           text not null default 'INR',
  subtotal           numeric(14,2),
  tax_total          numeric(14,2),
  delivery_charges   numeric(14,2) default 0,
  other_charges      numeric(14,2) default 0,
  total_amount       numeric(14,2),
  status             text not null default 'received' check (status in ('received','under_review','matched','discrepancy','approved','rejected','on_hold')),
  match_status       text not null default 'unmatched' check (match_status in ('unmatched','matched','discrepancy')),
  disputed_amount    numeric(14,2) not null default 0,
  extraction_method  text check (extraction_method in ('ai','heuristic','spreadsheet','manual')),
  field_flags        jsonb not null default '{}',
  matched_at         timestamptz,
  reviewed_by        uuid references auth.users(id) on delete set null,
  reviewed_at        timestamptz,
  review_notes       text,
  is_demo            boolean not null default false,
  created_by         uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete set null (supplier_id),
  foreign key (purchase_order_id, organization_id) references public.purchase_orders(id, organization_id) on delete set null (purchase_order_id),
  foreign key (document_id, organization_id) references public.documents(id, organization_id) on delete set null (document_id)
);
create index if not exists idx_invoices_org on public.invoices(organization_id, created_at desc);
create index if not exists idx_invoices_po on public.invoices(purchase_order_id);
create index if not exists idx_invoices_dup on public.invoices(organization_id, supplier_id, lower(invoice_number));
create trigger trg_invoices_updated before update on public.invoices
  for each row execute function public.set_updated_at();

create table if not exists public.invoice_items (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  invoice_id             uuid not null,
  purchase_order_item_id uuid,
  line_no                integer not null default 1,
  product_name           text not null,
  quantity               numeric(14,3) not null default 0,
  unit                   text,
  unit_price             numeric(14,2) not null default 0,
  tax_pct                numeric(6,3) not null default 0,
  line_total             numeric(14,2),
  created_at             timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (invoice_id, organization_id) references public.invoices(id, organization_id) on delete cascade,
  foreign key (purchase_order_item_id, organization_id) references public.purchase_order_items(id, organization_id) on delete set null (purchase_order_item_id)
);
create index if not exists idx_invoice_items_invoice on public.invoice_items(invoice_id);

create table if not exists public.invoice_discrepancies (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  invoice_id             uuid not null,
  invoice_item_id        uuid,
  purchase_order_item_id uuid,
  type                   text not null check (type in ('quantity_mismatch','received_quantity_mismatch','price_mismatch','tax_mismatch','duplicate_invoice','unexpected_charge','missing_grn','missing_po','unmatched_item','total_mismatch','supplier_mismatch')),
  severity               text not null default 'medium' check (severity in ('low','medium','high')),
  field                  text,
  expected_value         numeric(14,3),
  actual_value           numeric(14,3),
  disputed_amount        numeric(14,2) not null default 0,
  description            text not null,
  explanation            text,
  status                 text not null default 'open' check (status in ('open','resolved','waived')),
  resolution_note        text,
  resolved_by            uuid references auth.users(id) on delete set null,
  resolved_at            timestamptz,
  created_at             timestamptz not null default now(),
  foreign key (invoice_id, organization_id) references public.invoices(id, organization_id) on delete cascade,
  foreign key (invoice_item_id, organization_id) references public.invoice_items(id, organization_id) on delete cascade,
  foreign key (purchase_order_item_id, organization_id) references public.purchase_order_items(id, organization_id) on delete set null (purchase_order_item_id)
);
create index if not exists idx_discrepancies_invoice on public.invoice_discrepancies(invoice_id);
create index if not exists idx_discrepancies_org_status on public.invoice_discrepancies(organization_id, status);

-- ---------------------------------------------------------------------------
-- Budgets & spend ledger
-- ---------------------------------------------------------------------------
create table if not exists public.budgets (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  name                text not null,
  budget_type         text not null check (budget_type in ('monthly','category','project')),
  category            text,
  project             text,
  period_start        date not null,
  period_end          date not null,
  amount              numeric(14,2) not null check (amount > 0),
  alert_threshold_pct numeric(5,2) not null default 80 check (alert_threshold_pct > 0 and alert_threshold_pct <= 100),
  last_alert_level    text,
  is_demo             boolean not null default false,
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (period_end >= period_start),
  check ((budget_type = 'category' and category is not null) or (budget_type = 'project' and project is not null) or budget_type = 'monthly')
);
create index if not exists idx_budgets_org on public.budgets(organization_id, period_start);
create trigger trg_budgets_updated before update on public.budgets
  for each row execute function public.set_updated_at();

-- The spend ledger. Rows are written deterministically when a PO is placed
-- (status → ordered), or imported as historical records. Cancelling a PO
-- removes its ledger rows.
create table if not exists public.procurement_transactions (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  supplier_id       uuid,
  purchase_order_id uuid,
  invoice_id        uuid,
  product_id        uuid,
  product_name      text not null,
  category          text,
  project           text,
  quantity          numeric(14,3) not null default 0,
  unit              text,
  unit_price        numeric(14,2) not null default 0,
  net_amount        numeric(14,2) not null default 0,
  tax_amount        numeric(14,2) not null default 0,
  total_amount      numeric(14,2) not null default 0,
  transaction_date  date not null,
  source            text not null default 'po' check (source in ('po','invoice','historical','manual')),
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete set null (supplier_id),
  foreign key (purchase_order_id, organization_id) references public.purchase_orders(id, organization_id) on delete cascade,
  foreign key (invoice_id, organization_id) references public.invoices(id, organization_id) on delete set null (invoice_id),
  foreign key (product_id, organization_id) references public.products(id, organization_id) on delete set null (product_id)
);
create index if not exists idx_tx_org_date on public.procurement_transactions(organization_id, transaction_date);
create index if not exists idx_tx_supplier on public.procurement_transactions(supplier_id);
create index if not exists idx_tx_category on public.procurement_transactions(organization_id, category);

-- Snapshot of computed supplier performance (recomputed deterministically)
create table if not exists public.supplier_performance (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references public.organizations(id) on delete cascade,
  supplier_id            uuid not null,
  period_start           date,
  period_end             date,
  total_orders           integer not null default 0,
  delivered_orders       integer not null default 0,
  on_time_deliveries     integer not null default 0,
  late_deliveries        integer not null default 0,
  on_time_pct            numeric(6,2),
  avg_delay_days         numeric(8,2),
  total_value            numeric(16,2) not null default 0,
  received_qty           numeric(16,3) not null default 0,
  defective_qty          numeric(16,3) not null default 0,
  quality_issue_rate     numeric(6,2),
  quality_incidents      integer not null default 0,
  price_competitiveness  numeric(6,2),
  price_observations     integer not null default 0,
  overall_score          numeric(6,2),
  details                jsonb not null default '{}',
  computed_at            timestamptz not null default now(),
  foreign key (supplier_id, organization_id) references public.suppliers(id, organization_id) on delete cascade,
  unique (organization_id, supplier_id)
);
