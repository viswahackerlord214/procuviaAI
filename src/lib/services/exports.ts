import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import ExcelJS from "exceljs";
import type { ComparisonSession, Organization, PurchaseOrder, PurchaseOrderItem, Quotation, QuotationItem, Supplier } from "@/lib/types";
import { toNumber } from "@/lib/utils";

function fmtMoney(n: number | string | null | undefined, currency = "INR") {
  const v = toNumber(n);
  if (v === null) return "-";
  return `${currency} ${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Generate a clean, enterprise-grade Purchase Order PDF. */
export async function generatePurchaseOrderPdf(input: {
  org: Organization;
  po: PurchaseOrder;
  supplier: Supplier | null;
  items: PurchaseOrderItem[];
}): Promise<Uint8Array> {
  const { org, po, supplier, items } = input;
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.043, 0.075, 0.141);
  const emerald = rgb(0.02, 0.588, 0.412);
  const slate = rgb(0.39, 0.45, 0.55);
  const lineColor = rgb(0.88, 0.9, 0.93);

  let y = 795;

  // Header
  page.drawText("PROCUVIA AI", { x: 45, y, size: 11, font: bold, color: emerald });
  page.drawText("PURCHASE ORDER", { x: 410, y, size: 16, font: bold, color: navy });
  y -= 18;
  page.drawText(org.name, { x: 45, y, size: 13, font: bold, color: navy });
  page.drawText(`PO #: ${po.po_number}`, { x: 410, y, size: 10, font: bold, color: navy });
  y -= 14;
  if (org.address) page.drawText(org.address.slice(0, 65), { x: 45, y, size: 9, font, color: slate });
  page.drawText(`Date: ${po.order_date}`, { x: 410, y, size: 9, font, color: slate });
  y -= 12;
  page.drawText(`Status: ${po.status.toUpperCase()}`, { x: 410, y, size: 9, font, color: slate });
  if (po.expected_delivery_date) {
    y -= 12;
    page.drawText(`Expected Delivery: ${po.expected_delivery_date}`, { x: 410, y, size: 9, font, color: slate });
  }

  y -= 20;
  page.drawLine({ start: { x: 45, y }, end: { x: 550, y }, thickness: 1, color: lineColor });
  y -= 18;

  // Supplier Box
  page.drawText("SUPPLIER", { x: 45, y, size: 8, font: bold, color: slate });
  page.drawText("TERMS & DELIVERY", { x: 310, y, size: 8, font: bold, color: slate });
  y -= 14;
  page.drawText(supplier?.name ?? "Supplier", { x: 45, y, size: 11, font: bold, color: navy });
  page.drawText(`Payment Terms: ${po.payment_terms || "Standard"}`, { x: 310, y, size: 9, font, color: navy });
  y -= 13;
  if (supplier?.email) page.drawText(supplier.email, { x: 45, y, size: 9, font, color: slate });
  if (po.delivery_address) page.drawText(`Ship to: ${po.delivery_address.slice(0, 40)}`, { x: 310, y, size: 9, font, color: slate });

  y -= 26;

  // Table header
  page.drawRectangle({ x: 45, y: y - 4, width: 505, height: 18, color: rgb(0.95, 0.96, 0.98) });
  page.drawText("#", { x: 50, y, size: 8, font: bold, color: slate });
  page.drawText("Item", { x: 70, y, size: 8, font: bold, color: slate });
  page.drawText("Qty", { x: 280, y, size: 8, font: bold, color: slate });
  page.drawText("Unit Price", { x: 335, y, size: 8, font: bold, color: slate });
  page.drawText("Tax %", { x: 415, y, size: 8, font: bold, color: slate });
  page.drawText("Line Total", { x: 465, y, size: 8, font: bold, color: slate });
  y -= 20;

  for (const item of items) {
    if (y < 140) break;
    page.drawText(String(item.line_no), { x: 50, y, size: 9, font, color: slate });
    page.drawText(item.product_name.slice(0, 38), { x: 70, y, size: 9, font: bold, color: navy });
    page.drawText(`${toNumber(item.quantity) ?? 0} ${item.unit ?? ""}`, { x: 280, y, size: 9, font, color: navy });
    page.drawText(fmtMoney(item.unit_price, po.currency), { x: 335, y, size: 9, font, color: navy });
    page.drawText(`${toNumber(item.tax_pct) ?? 0}%`, { x: 415, y, size: 9, font, color: navy });
    page.drawText(fmtMoney(item.line_total, po.currency), { x: 465, y, size: 9, font: bold, color: navy });
    y -= 18;
    page.drawLine({ start: { x: 45, y: y + 6 }, end: { x: 550, y: y + 6 }, thickness: 0.5, color: lineColor });
  }

  y -= 16;
  const totals: [string, string, boolean][] = [
    ["Subtotal", fmtMoney(po.subtotal, po.currency), false],
    ["Tax Total", fmtMoney(po.tax_total, po.currency), false],
    ["Delivery Charges", fmtMoney(po.delivery_charges, po.currency), false],
    ["Other Charges", fmtMoney(po.other_charges, po.currency), false],
    ["Grand Total", fmtMoney(po.total_amount, po.currency), true],
  ];

  for (const [label, val, isBold] of totals) {
    page.drawText(label, { x: 360, y, size: isBold ? 10 : 9, font: isBold ? bold : font, color: isBold ? navy : slate });
    page.drawText(val, { x: 455, y, size: isBold ? 10 : 9, font: isBold ? bold : font, color: isBold ? emerald : navy });
    y -= 15;
  }

  if (po.notes) {
    y -= 16;
    page.drawText("Notes:", { x: 45, y, size: 8, font: bold, color: slate });
    y -= 12;
    page.drawText(po.notes.slice(0, 110), { x: 45, y, size: 9, font, color: slate });
  }

  return pdf.save();
}

/** Generate a Quotation Comparison Report in Excel (.xlsx) format. */
export async function generateComparisonExcel(input: {
  org: Organization;
  session: ComparisonSession;
  quotations: (Quotation & { items: QuotationItem[]; supplier_name?: string })[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Procuvia AI";
  const ws = wb.addWorksheet("Quotation Comparison");

  ws.addRow([`Procuvia AI — Quotation Comparison Report: ${input.session.title}`]);
  ws.addRow([`Organization: ${input.org.name}`, `Status: ${input.session.status}`, `Currency: ${input.org.currency}`]);
  ws.addRow([]);

  const headerRow = ws.addRow([
    "Supplier",
    "Quotation #",
    "Product(s)",
    "Subtotal",
    "Discount",
    "Tax",
    "Delivery",
    "Total Landed Cost",
    "Delivery Days",
    "Warranty",
    "Payment Terms",
    "Status",
  ]);
  headerRow.font = { bold: true };

  for (const q of input.quotations) {
    ws.addRow([
      q.supplier_name || q.supplier_name_raw || "Unknown",
      q.quotation_number || "-",
      q.items.map((i) => `${i.product_name} (${toNumber(i.quantity) ?? 0} ${i.unit ?? ""})`).join("; "),
      toNumber(q.subtotal) ?? 0,
      toNumber(q.discount_total) ?? 0,
      toNumber(q.tax_total) ?? 0,
      toNumber(q.delivery_charges) ?? 0,
      toNumber(q.total_amount) ?? 0,
      q.delivery_days ?? "-",
      q.warranty || "-",
      q.payment_terms || "-",
      q.status,
    ]);
  }

  ws.columns.forEach((col) => {
    col.width = 18;
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

/** Generate a Quotation Comparison Report in PDF format. */
export async function generateComparisonPdf(input: {
  org: Organization;
  session: ComparisonSession;
  quotations: (Quotation & { items: QuotationItem[]; supplier_name?: string })[];
  summary?: string | null;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([841.89, 595.28]); // A4 Landscape
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.043, 0.075, 0.141);
  const emerald = rgb(0.02, 0.588, 0.412);
  const slate = rgb(0.39, 0.45, 0.55);

  let y = 550;
  page.drawText("PROCUVIA AI — QUOTATION COMPARISON REPORT", { x: 40, y, size: 11, font: bold, color: emerald });
  y -= 20;
  page.drawText(input.session.title, { x: 40, y, size: 16, font: bold, color: navy });
  y -= 16;
  page.drawText(`${input.org.name}  |  Status: ${input.session.status.toUpperCase()}  |  Quotations: ${input.quotations.length}`, {
    x: 40,
    y,
    size: 9,
    font,
    color: slate,
  });

  if (input.summary) {
    y -= 22;
    page.drawText(`Recommendation: ${input.summary.slice(0, 120)}`, { x: 40, y, size: 10, font: bold, color: navy });
  }

  y -= 28;
  const cols = [
    { label: "Supplier", x: 40 },
    { label: "Quote #", x: 185 },
    { label: "Subtotal", x: 270 },
    { label: "Tax", x: 360 },
    { label: "Delivery", x: 440 },
    { label: "Landed Cost", x: 520 },
    { label: "Lead Time", x: 630 },
    { label: "Payment Terms", x: 700 },
  ];
  for (const c of cols) page.drawText(c.label, { x: c.x, y, size: 8, font: bold, color: slate });
  y -= 18;

  for (const q of input.quotations) {
    if (y < 60) break;
    page.drawText((q.supplier_name || q.supplier_name_raw || "Unknown").slice(0, 24), { x: 40, y, size: 9, font: bold, color: navy });
    page.drawText((q.quotation_number || "-").slice(0, 14), { x: 185, y, size: 9, font, color: slate });
    page.drawText(fmtMoney(q.subtotal, q.currency), { x: 270, y, size: 9, font, color: navy });
    page.drawText(fmtMoney(q.tax_total, q.currency), { x: 360, y, size: 9, font, color: navy });
    page.drawText(fmtMoney(q.delivery_charges, q.currency), { x: 440, y, size: 9, font, color: navy });
    page.drawText(fmtMoney(q.total_amount, q.currency), { x: 520, y, size: 9, font: bold, color: emerald });
    page.drawText(q.delivery_days != null ? `${q.delivery_days}d` : "-", { x: 630, y, size: 9, font, color: navy });
    page.drawText((q.payment_terms || "-").slice(0, 20), { x: 700, y, size: 9, font, color: slate });
    y -= 20;
  }

  return pdf.save();
}
