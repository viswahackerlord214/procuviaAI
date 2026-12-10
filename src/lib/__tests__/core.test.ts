import test from "node:test";
import assert from "node:assert/strict";
import { calculateOrderTotals } from "../services/finance";
import { normalizeProductName, scoreQuotations, DEFAULT_WEIGHTS } from "../services/comparison";
import { runThreeWayMatch } from "../services/reconciliation";
import type { Invoice, InvoiceItem, PurchaseOrder, PurchaseOrderItem, Quotation, QuotationItem } from "../types";

test("Deterministic Finance Engine: BuildCore landed costs", () => {
  const abc = calculateOrderTotals([{ quantity: 100, unitPrice: 5000, taxPct: 18 }], 10000, 0);
  assert.equal(abc.totals.subtotal, 500000);
  assert.equal(abc.totals.taxTotal, 90000);
  assert.equal(abc.totals.totalAmount, 600000);

  const prime = calculateOrderTotals([{ quantity: 100, unitPrice: 4800, taxPct: 18 }], 20000, 0);
  assert.equal(prime.totals.totalAmount, 586400);

  const national = calculateOrderTotals([{ quantity: 100, unitPrice: 5100, taxPct: 18 }], 0, 0);
  assert.equal(national.totals.totalAmount, 601800);
});

test("Product Normalization: equivalent steel rod descriptions", () => {
  assert.equal(normalizeProductName("TMT Steel Rod 12mm").canonicalKey, "steel_rebar_12mm");
  assert.equal(normalizeProductName("Reinforcement Bar 12 MM").canonicalKey, "steel_rebar_12mm");
  assert.equal(normalizeProductName("Steel Reinforcement Rod - 12mm").canonicalKey, "steel_rebar_12mm");
});

test("Weighted Scoring: does not blindly pick cheapest", () => {
  const mkQuote = (id: string, name: string, total: number, days: number, warrantyMonths: number, paymentDays: number) =>
    ({
      id,
      supplier_id: id,
      supplier_name: name,
      total_amount: total,
      delivery_days: days,
      delivery_timeline: `${days} days`,
      warranty: `${warrantyMonths} months`,
      warranty_months: warrantyMonths,
      payment_terms: `Net ${paymentDays}`,
      payment_days: paymentDays,
      items: [{ id: "1", product_name: "TMT Steel Rod 12mm" } as QuotationItem],
    }) as unknown as Quotation & { items: QuotationItem[]; supplier_name: string };

  const scores = scoreQuotations(
    [
      mkQuote("q1", "Prime Metals", 586400, 14, 6, 15),
      mkQuote("q2", "National Steel", 601800, 3, 24, 45),
    ],
    { ...DEFAULT_WEIGHTS, cost: 20, delivery: 30, warranty: 25, payment: 25, specs: 0, history: 0 },
  );
  assert.equal(scores[0].supplierName, "National Steel");
});

test("Three-Way Invoice Reconciliation: PO=100, GRN=90, Invoice=100 -> 59,000 disputed", () => {
  const po = { id: "po1", po_number: "PO-2026-0001", supplier_id: "s1", delivery_charges: 10000, other_charges: 0 } as PurchaseOrder;
  const poi = {
    id: "poi1",
    product_name: "TMT Steel Rod 12mm",
    quantity: 100,
    received_qty: 90,
    unit_price: 5000,
    tax_pct: 18,
  } as PurchaseOrderItem;
  const inv = {
    id: "inv1",
    invoice_number: "INV-ABC-881",
    supplier_id: "s1",
    purchase_order_id: "po1",
    delivery_charges: 10000,
    other_charges: 0,
    total_amount: 600000,
  } as Invoice;
  const invi = {
    id: "invi1",
    purchase_order_item_id: "poi1",
    product_name: "TMT Steel Rod 12mm",
    quantity: 100,
    unit_price: 5000,
    tax_pct: 18,
  } as InvoiceItem;

  const res = runThreeWayMatch({
    invoice: inv,
    invoiceItems: [invi],
    po,
    poItems: [poi],
    hasGrn: true,
    duplicateInvoiceIds: [],
  });

  assert.equal(res.matchStatus, "discrepancy");
  assert.ok(res.discrepancies.some((d) => d.type === "received_quantity_mismatch"));
  assert.equal(res.disputedAmount, 59000);
});
