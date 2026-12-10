/**
 * Row types mirroring supabase/migrations. Numeric columns arrive from
 * PostgREST as numbers (or strings for very large values) — always pass
 * through toNumber() before arithmetic.
 */
export type AppRole = "admin" | "procurement_manager" | "viewer";
export type Num = number | string | null;

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  job_title: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  industry: string | null;
  country: string | null;
  currency: string;
  default_tax_rate: Num;
  address: string | null;
  tax_id: string | null;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
}

export interface Supplier {
  id: string;
  organization_id: string;
  name: string;
  company_name: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  categories: string[];
  tax_id: string | null;
  payment_terms: string | null;
  notes: string | null;
  status: "active" | "inactive" | "blocked";
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export type DocType = "quotation" | "invoice" | "grn" | "supplier" | "purchase_order" | "report" | "other";
export interface DocumentRow {
  id: string;
  organization_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  doc_type: DocType;
  status: "uploaded" | "processing" | "extracted" | "needs_review" | "failed";
  extracted_text: string | null;
  extraction: unknown;
  error: string | null;
  is_demo: boolean;
  uploaded_by: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  organization_id: string;
  name: string;
  normalized_key: string;
  category: string | null;
  unit: string | null;
  specs: Record<string, unknown>;
}

export interface CriteriaWeights {
  cost: number;
  specs: number;
  delivery: number;
  warranty: number;
  payment: number;
  history: number;
}

export type SessionStatus = "draft" | "analyzing" | "ready" | "approved" | "rejected" | "clarification" | "closed";
export interface ComparisonSession {
  id: string;
  organization_id: string;
  title: string;
  description: string | null;
  category: string | null;
  project: string | null;
  status: SessionStatus;
  criteria_weights: CriteriaWeights;
  selected_quotation_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Per-field review flags produced by extraction validation. */
export type FieldFlag = { status: "missing" | "uncertain" | "invalid" | "ok"; reason?: string };

export type QuotationStatus = "pending" | "extracting" | "needs_review" | "verified" | "approved" | "rejected" | "failed";
export interface Quotation {
  id: string;
  organization_id: string;
  session_id: string | null;
  supplier_id: string | null;
  document_id: string | null;
  supplier_name_raw: string | null;
  supplier_contact: { person?: string | null; email?: string | null; phone?: string | null; address?: string | null };
  quotation_number: string | null;
  quotation_date: string | null;
  currency: string;
  subtotal: Num;
  discount_total: Num;
  tax_total: Num;
  delivery_charges: Num;
  other_charges: Num;
  total_amount: Num;
  delivery_days: number | null;
  delivery_timeline: string | null;
  warranty: string | null;
  warranty_months: number | null;
  payment_terms: string | null;
  payment_days: number | null;
  validity_text: string | null;
  validity_date: string | null;
  status: QuotationStatus;
  extraction_method: "ai" | "heuristic" | "spreadsheet" | "manual" | null;
  extraction_confidence: Num;
  field_flags: Record<string, FieldFlag>;
  source_refs: Record<string, string>;
  notes: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface QuotationItem {
  id: string;
  organization_id: string;
  quotation_id: string;
  line_no: number;
  product_id: string | null;
  product_name: string;
  description: string | null;
  normalized_key: string | null;
  specs: Record<string, unknown>;
  quantity: Num;
  unit: string | null;
  unit_price: Num;
  discount_pct: Num;
  discount_amount: Num;
  tax_pct: Num;
  line_total: Num;
  source_ref: string | null;
  flags: Record<string, FieldFlag>;
}

export interface ComparisonResult {
  id: string;
  organization_id: string;
  session_id: string;
  execution_id: string | null;
  weights: CriteriaWeights;
  scores: unknown;
  product_matches: unknown;
  recommended_quotation_id: string | null;
  recommended_supplier_id: string | null;
  summary: string | null;
  explanation: string | null;
  advantages: unknown;
  disadvantages: unknown;
  risks: unknown;
  evidence: unknown;
  generated_by: "ai" | "deterministic";
  model: string | null;
  created_at: string;
}

export interface QuotationApproval {
  id: string;
  session_id: string;
  quotation_id: string | null;
  action: "select" | "approve" | "reject" | "request_clarification" | "comment" | "reopen";
  comment: string | null;
  actor_id: string | null;
  created_at: string;
}

export type POStatus = "draft" | "pending_approval" | "approved" | "ordered" | "partially_received" | "received" | "cancelled";
export interface PurchaseOrder {
  id: string;
  organization_id: string;
  po_number: string;
  supplier_id: string;
  quotation_id: string | null;
  session_id: string | null;
  status: POStatus;
  order_date: string;
  expected_delivery_date: string | null;
  delivery_address: string | null;
  payment_terms: string | null;
  currency: string;
  category: string | null;
  project: string | null;
  subtotal: Num;
  discount_total: Num;
  tax_total: Num;
  delivery_charges: Num;
  other_charges: Num;
  total_amount: Num;
  notes: string | null;
  approved_by: string | null;
  approved_at: string | null;
  ordered_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PurchaseOrderItem {
  id: string;
  organization_id: string;
  purchase_order_id: string;
  line_no: number;
  product_id: string | null;
  quotation_item_id: string | null;
  product_name: string;
  description: string | null;
  quantity: Num;
  unit: string | null;
  unit_price: Num;
  discount_pct: Num;
  tax_pct: Num;
  line_subtotal: Num;
  tax_amount: Num;
  line_total: Num;
  received_qty: Num;
  accepted_qty: Num;
  rejected_qty: Num;
  damaged_qty: Num;
}

export interface GoodsReceipt {
  id: string;
  organization_id: string;
  grn_number: string;
  purchase_order_id: string;
  supplier_id: string;
  receipt_date: string;
  delivery_note_ref: string | null;
  notes: string | null;
  document_id: string | null;
  status: "recorded" | "cancelled";
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
}

export interface GoodsReceiptItem {
  id: string;
  goods_receipt_id: string;
  purchase_order_item_id: string;
  quantity_received: Num;
  quantity_damaged: Num;
  quantity_rejected: Num;
  quantity_accepted: Num;
  notes: string | null;
}

export type InvoiceStatus = "received" | "under_review" | "matched" | "discrepancy" | "approved" | "rejected" | "on_hold";
export interface Invoice {
  id: string;
  organization_id: string;
  invoice_number: string;
  supplier_id: string | null;
  purchase_order_id: string | null;
  document_id: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string;
  subtotal: Num;
  tax_total: Num;
  delivery_charges: Num;
  other_charges: Num;
  total_amount: Num;
  status: InvoiceStatus;
  match_status: "unmatched" | "matched" | "discrepancy";
  disputed_amount: Num;
  extraction_method: "ai" | "heuristic" | "spreadsheet" | "manual" | null;
  field_flags: Record<string, FieldFlag>;
  matched_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  is_demo: boolean;
  created_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  purchase_order_item_id: string | null;
  line_no: number;
  product_name: string;
  quantity: Num;
  unit: string | null;
  unit_price: Num;
  tax_pct: Num;
  line_total: Num;
}

export type DiscrepancyType =
  | "quantity_mismatch"
  | "received_quantity_mismatch"
  | "price_mismatch"
  | "tax_mismatch"
  | "duplicate_invoice"
  | "unexpected_charge"
  | "missing_grn"
  | "missing_po"
  | "unmatched_item"
  | "total_mismatch"
  | "supplier_mismatch";

export interface InvoiceDiscrepancy {
  id: string;
  organization_id: string;
  invoice_id: string;
  invoice_item_id: string | null;
  purchase_order_item_id: string | null;
  type: DiscrepancyType;
  severity: "low" | "medium" | "high";
  field: string | null;
  expected_value: Num;
  actual_value: Num;
  disputed_amount: Num;
  description: string;
  explanation: string | null;
  status: "open" | "resolved" | "waived";
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface Budget {
  id: string;
  organization_id: string;
  name: string;
  budget_type: "monthly" | "category" | "project";
  category: string | null;
  project: string | null;
  period_start: string;
  period_end: string;
  amount: Num;
  alert_threshold_pct: Num;
  last_alert_level: string | null;
  is_demo: boolean;
  created_at: string;
}

export interface ProcurementTransaction {
  id: string;
  organization_id: string;
  supplier_id: string | null;
  purchase_order_id: string | null;
  invoice_id: string | null;
  product_id: string | null;
  product_name: string;
  category: string | null;
  project: string | null;
  quantity: Num;
  unit: string | null;
  unit_price: Num;
  net_amount: Num;
  tax_amount: Num;
  total_amount: Num;
  transaction_date: string;
  source: "po" | "invoice" | "historical" | "manual";
  is_demo: boolean;
}

export type AgentName =
  | "document_intelligence"
  | "quote_analysis"
  | "recommendation"
  | "reconciliation"
  | "spend_intelligence"
  | "supplier_intelligence"
  | "copilot"
  | "evaluation";

export interface AIExecution {
  id: string;
  organization_id: string;
  agent: AgentName;
  task: string;
  status: "queued" | "running" | "succeeded" | "failed" | "timeout" | "cancelled";
  mode: "ai" | "deterministic";
  input_ref: Record<string, unknown>;
  input_summary: string | null;
  output: unknown;
  error: unknown;
  model: string | null;
  prompt_version: string | null;
  attempts: number;
  max_attempts: number;
  timeout_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_usd: Num;
  duration_ms: number | null;
  started_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface AIExecutionStep {
  id: string;
  execution_id: string;
  step_no: number;
  step_type: "llm_call" | "tool_call" | "validation" | "retry" | "deterministic" | "guardrail";
  name: string;
  status: "running" | "succeeded" | "failed" | "skipped";
  input: unknown;
  output: unknown;
  error: string | null;
  duration_ms: number | null;
  created_at: string;
}

export interface Notification {
  id: string;
  organization_id: string;
  user_id: string | null;
  type: string;
  severity: "info" | "success" | "warning" | "critical";
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

/** A reference to a source record that supports an AI or analytic claim. */
export interface DataRef {
  type: "quotation" | "quotation_item" | "purchase_order" | "invoice" | "goods_receipt" | "supplier" | "transaction" | "budget" | "document" | "session";
  id: string;
  label: string;
  href?: string;
  detail?: string;
}

export type ProjectType = "civil" | "electrical" | "infrastructure" | "commercial" | "residential" | "industrial" | "other";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";
export type ProjectRole = "project_manager" | "site_engineer" | "procurement" | "viewer";

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  code: string | null;
  description: string | null;
  project_type: ProjectType;
  location: string | null;
  client_name: string | null;
  project_manager_id: string | null;
  start_date: string | null;
  end_date: string | null;
  approved_budget: Num;
  status: ProjectStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMember {
  id: string;
  organization_id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  created_at: string;
}

export interface ProcurementRequest {
  id: string;
  organization_id: string;
  project_id: string;
  request_number: string;
  title: string;
  description: string | null;
  category: string | null;
  quantity: Num;
  unit: string | null;
  estimated_budget: Num;
  needed_by: string | null;
  priority: "low" | "medium" | "high" | "urgent";
  status: "open" | "in_quoting" | "ordered" | "fulfilled" | "cancelled";
  requested_by: string | null;
  created_at: string;
}

export type SiteWorkCategory = "civil" | "electrical" | "plumbing" | "structural" | "finishing" | "mechanical" | "safety" | "other";

export interface SitePhoto {
  id: string;
  organization_id: string;
  project_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  caption: string | null;
  work_category: SiteWorkCategory;
  activity_milestone: string | null;
  taken_at: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface DailySiteReport {
  id: string;
  organization_id: string;
  project_id: string;
  report_date: string;
  submitted_by: string | null;
  status: "draft" | "submitted" | "reviewed";
  work_completed: string;
  work_in_progress: string;
  work_planned_next: string;
  delays_issues: string | null;
  remarks: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailySiteReportComment {
  id: string;
  organization_id: string;
  report_id: string;
  author_id: string | null;
  comment: string;
  created_at: string;
}
