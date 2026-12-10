import type { DiscrepancyType, Invoice, InvoiceItem, PurchaseOrder, PurchaseOrderItem } from "@/lib/types";
import { toNumber } from "@/lib/utils";
import { round2 } from "./finance";

export interface DetectedDiscrepancy {
  type: DiscrepancyType;
  severity: "low" | "medium" | "high";
  field: string;
  invoice_item_id?: string | null;
  purchase_order_item_id?: string | null;
  expected_value: number | null;
  actual_value: number | null;
  disputed_amount: number;
  description: string;
}

export interface ReconciliationResult {
  matchStatus: "matched" | "discrepancy";
  disputedAmount: number;
  discrepancies: DetectedDiscrepancy[];
}

/**
 * Deterministic Three-Way Matching Engine:
 *   Purchase Order  vs  Goods Receipt Note(s)  vs  Supplier Invoice
 *
 * All discrepancy amounts are computed in deterministic TypeScript arithmetic.
 * Never automatically approves or pays an invoice.
 */
export function runThreeWayMatch(input: {
  invoice: Invoice;
  invoiceItems: InvoiceItem[];
  po: PurchaseOrder | null;
  poItems: PurchaseOrderItem[];
  hasGrn: boolean;
  duplicateInvoiceIds: string[];
}): ReconciliationResult {
  const discrepancies: DetectedDiscrepancy[] = [];
  const { invoice, invoiceItems, po, poItems, hasGrn, duplicateInvoiceIds } = input;

  // 1. Duplicate invoice check
  if (duplicateInvoiceIds.length > 0) {
    discrepancies.push({
      type: "duplicate_invoice",
      severity: "high",
      field: "invoice_number",
      expected_value: 0,
      actual_value: duplicateInvoiceIds.length,
      disputed_amount: round2(toNumber(invoice.total_amount) ?? 0),
      description: `Duplicate invoice number "${invoice.invoice_number}" already exists for this supplier.`,
    });
  }

  // 2. Missing PO check
  if (!po) {
    discrepancies.push({
      type: "missing_po",
      severity: "high",
      field: "purchase_order_id",
      expected_value: null,
      actual_value: null,
      disputed_amount: round2(toNumber(invoice.total_amount) ?? 0),
      description: "Invoice is not linked to any Purchase Order.",
    });
    return {
      matchStatus: "discrepancy",
      disputedAmount: round2(toNumber(invoice.total_amount) ?? 0),
      discrepancies,
    };
  }

  // 3. Supplier mismatch
  if (invoice.supplier_id && po.supplier_id && invoice.supplier_id !== po.supplier_id) {
    discrepancies.push({
      type: "supplier_mismatch",
      severity: "high",
      field: "supplier_id",
      expected_value: null,
      actual_value: null,
      disputed_amount: round2(toNumber(invoice.total_amount) ?? 0),
      description: "Invoice supplier does not match the Purchase Order supplier.",
    });
  }

  // 4. Missing GRN check
  if (!hasGrn) {
    discrepancies.push({
      type: "missing_grn",
      severity: "high",
      field: "goods_receipt",
      expected_value: 1,
      actual_value: 0,
      disputed_amount: round2(toNumber(invoice.total_amount) ?? 0),
      description: `No Goods Receipt Note (GRN) has been recorded for PO ${po.po_number}. Delivery has not been verified.`,
    });
  }

  // 5. Line-by-line three-way match
  const matchedPoIds = new Set<string>();
  for (const invItem of invoiceItems) {
    const poItem =
      (invItem.purchase_order_item_id ? poItems.find((p) => p.id === invItem.purchase_order_item_id) : null) ??
      poItems.find((p) => !matchedPoIds.has(p.id) && p.product_name.toLowerCase().trim() === invItem.product_name.toLowerCase().trim()) ??
      poItems.find((p) => !matchedPoIds.has(p.id) && p.product_name.toLowerCase().includes(invItem.product_name.toLowerCase().slice(0, 12)));

    if (!poItem) {
      const lineTotal = round2((toNumber(invItem.quantity) ?? 0) * (toNumber(invItem.unit_price) ?? 0) * (1 + (toNumber(invItem.tax_pct) ?? 0) / 100));
      discrepancies.push({
        type: "unmatched_item",
        severity: "high",
        field: "product_name",
        invoice_item_id: invItem.id,
        expected_value: null,
        actual_value: lineTotal,
        disputed_amount: lineTotal,
        description: `Invoiced item "${invItem.product_name}" does not match any line item on PO ${po.po_number}.`,
      });
      continue;
    }

    matchedPoIds.add(poItem.id);

    const invQty = toNumber(invItem.quantity) ?? 0;
    const poQty = toNumber(poItem.quantity) ?? 0;
    const recQty = toNumber(poItem.received_qty) ?? 0;
    const invPrice = toNumber(invItem.unit_price) ?? 0;
    const poPrice = toNumber(poItem.unit_price) ?? 0;
    const invTax = toNumber(invItem.tax_pct) ?? 0;
    const poTax = toNumber(poItem.tax_pct) ?? 0;

    // 5a. Invoice qty > PO qty
    if (invQty > poQty + 0.001) {
      const excess = round2(invQty - poQty);
      const disputed = round2(excess * invPrice * (1 + invTax / 100));
      discrepancies.push({
        type: "quantity_mismatch",
        severity: "high",
        field: "quantity",
        invoice_item_id: invItem.id,
        purchase_order_item_id: poItem.id,
        expected_value: poQty,
        actual_value: invQty,
        disputed_amount: disputed,
        description: `"${invItem.product_name}": Invoice bills ${invQty} ${invItem.unit ?? "units"}, exceeding PO quantity of ${poQty}.`,
      });
    }

    // 5b. Invoice qty > Received (GRN) qty
    if (hasGrn && invQty > recQty + 0.001) {
      const excess = round2(invQty - recQty);
      const disputed = round2(excess * poPrice * (1 + poTax / 100));
      discrepancies.push({
        type: "received_quantity_mismatch",
        severity: "high",
        field: "received_qty",
        invoice_item_id: invItem.id,
        purchase_order_item_id: poItem.id,
        expected_value: recQty,
        actual_value: invQty,
        disputed_amount: disputed,
        description: `"${invItem.product_name}": PO ordered ${poQty}, only ${recQty} received via GRN, but invoice bills ${invQty} (${excess} unreceived units).`,
      });
    }

    // 5c. Unit price mismatch (> 0.5% or > 0.01)
    if (Math.abs(invPrice - poPrice) > Math.max(0.01, poPrice * 0.005)) {
      const diff = round2((invPrice - poPrice) * invQty * (1 + invTax / 100));
      discrepancies.push({
        type: "price_mismatch",
        severity: invPrice > poPrice ? "high" : "low",
        field: "unit_price",
        invoice_item_id: invItem.id,
        purchase_order_item_id: poItem.id,
        expected_value: poPrice,
        actual_value: invPrice,
        disputed_amount: Math.max(0, diff),
        description: `"${invItem.product_name}": Unit price on invoice (${invPrice}) differs from PO (${poPrice}).`,
      });
    }

    // 5d. Tax percentage mismatch
    if (Math.abs(invTax - poTax) > 0.05) {
      const expectedTaxAmt = round2(invQty * invPrice * (poTax / 100));
      const actualTaxAmt = round2(invQty * invPrice * (invTax / 100));
      discrepancies.push({
        type: "tax_mismatch",
        severity: "medium",
        field: "tax_pct",
        invoice_item_id: invItem.id,
        purchase_order_item_id: poItem.id,
        expected_value: poTax,
        actual_value: invTax,
        disputed_amount: Math.max(0, round2(actualTaxAmt - expectedTaxAmt)),
        description: `"${invItem.product_name}": Tax rate on invoice (${invTax}%) differs from PO (${poTax}%).`,
      });
    }
  }

  // 6. Unexpected delivery or other charges
  const invDelivery = toNumber(invoice.delivery_charges) ?? 0;
  const poDelivery = toNumber(po.delivery_charges) ?? 0;
  if (invDelivery > poDelivery + 0.01) {
    const diff = round2(invDelivery - poDelivery);
    discrepancies.push({
      type: "unexpected_charge",
      severity: "medium",
      field: "delivery_charges",
      expected_value: poDelivery,
      actual_value: invDelivery,
      disputed_amount: diff,
      description: `Delivery charges on invoice (${invDelivery}) exceed PO delivery charges (${poDelivery}).`,
    });
  }

  const invOther = toNumber(invoice.other_charges) ?? 0;
  const poOther = toNumber(po.other_charges) ?? 0;
  if (invOther > poOther + 0.01) {
    const diff = round2(invOther - poOther);
    discrepancies.push({
      type: "unexpected_charge",
      severity: "medium",
      field: "other_charges",
      expected_value: poOther,
      actual_value: invOther,
      disputed_amount: diff,
      description: `Unexpected additional charges (${invOther}) exceed PO other charges (${poOther}).`,
    });
  }

  const disputedAmount = round2(discrepancies.reduce((s, d) => s + Math.max(0, d.disputed_amount), 0));
  return {
    matchStatus: discrepancies.length === 0 ? "matched" : "discrepancy",
    disputedAmount,
    discrepancies,
  };
}
