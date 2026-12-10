/**
 * Deterministic financial calculations.
 * All monetary arithmetic in Procuvia runs here — never delegated to an LLM.
 */

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface LineCalcInput {
  quantity: number;
  unitPrice: number;
  discountPct?: number;
  discountAmount?: number;
  taxPct?: number;
}

export interface LineCalcResult {
  gross: number;
  discount: number;
  subtotal: number;
  taxAmount: number;
  lineTotal: number;
}

export function calculateLine(input: LineCalcInput): LineCalcResult {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const price = Math.max(0, Number(input.unitPrice) || 0);
  const gross = round2(qty * price);
  const discPct = Math.max(0, Math.min(100, Number(input.discountPct) || 0));
  const discount =
    input.discountAmount && input.discountAmount > 0
      ? round2(Math.min(gross, input.discountAmount))
      : round2((gross * discPct) / 100);
  const subtotal = round2(Math.max(0, gross - discount));
  const taxPct = Math.max(0, Math.min(100, Number(input.taxPct) || 0));
  const taxAmount = round2((subtotal * taxPct) / 100);
  const lineTotal = round2(subtotal + taxAmount);
  return { gross, discount, subtotal, taxAmount, lineTotal };
}

export interface OrderTotals {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  deliveryCharges: number;
  otherCharges: number;
  totalAmount: number;
}

export function calculateOrderTotals(
  lines: LineCalcInput[],
  deliveryCharges = 0,
  otherCharges = 0,
): { lines: LineCalcResult[]; totals: OrderTotals } {
  const computed = lines.map(calculateLine);
  const subtotal = round2(computed.reduce((s, l) => s + l.subtotal, 0));
  const discountTotal = round2(computed.reduce((s, l) => s + l.discount, 0));
  const taxTotal = round2(computed.reduce((s, l) => s + l.taxAmount, 0));
  const delivery = round2(Math.max(0, Number(deliveryCharges) || 0));
  const other = round2(Math.max(0, Number(otherCharges) || 0));
  const totalAmount = round2(subtotal + taxTotal + delivery + other);
  return {
    lines: computed,
    totals: { subtotal, discountTotal, taxTotal, deliveryCharges: delivery, otherCharges: other, totalAmount },
  };
}
