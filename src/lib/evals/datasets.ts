/**
 * Manually verified evaluation datasets for Procuvia's AI & deterministic engines.
 * Every expected answer is explicitly authored and verified — never fabricated.
 */

export const NORMALIZATION_EVAL_CASES = [
  {
    id: "norm-steel-12mm",
    inputs: ["TMT Steel Rod 12mm", "Reinforcement Bar 12 MM", "Steel Reinforcement Rod - 12mm"],
    expectedCanonicalKey: "steel_rebar_12mm",
  },
  {
    id: "norm-cement-50kg",
    inputs: ["OPC Cement 50kg Bag", "Portland Cement 50 KG"],
    expectedCanonicalKey: "cement_50kg",
  },
  {
    id: "norm-sand",
    inputs: ["River Construction Sand", "M-Sand Construction"],
    expectedCanonicalKey: "sand",
  },
];

export const RECONCILIATION_EVAL_CASES = [
  {
    id: "recon-short-delivery",
    description: "PO=100, GRN=90, Invoice=100 @ 5000 + 18% GST -> must flag received_quantity_mismatch with disputed=59000",
    poQty: 100,
    recQty: 90,
    invQty: 100,
    poPrice: 5000,
    invPrice: 5000,
    poTax: 18,
    invTax: 18,
    expectedTypes: ["received_quantity_mismatch"],
    expectedDisputed: 59000,
  },
  {
    id: "recon-price-overcharge",
    description: "PO=50 @ 400, GRN=50, Invoice=50 @ 450 + 18% GST -> must flag price_mismatch with disputed=2950",
    poQty: 50,
    recQty: 50,
    invQty: 50,
    poPrice: 400,
    invPrice: 450,
    poTax: 18,
    invTax: 18,
    expectedTypes: ["price_mismatch"],
    expectedDisputed: 2950,
  },
  {
    id: "recon-clean-match",
    description: "PO=100, GRN=100, Invoice=100 @ 5000 + 18% GST -> clean match, 0 disputed",
    poQty: 100,
    recQty: 100,
    invQty: 100,
    poPrice: 5000,
    invPrice: 5000,
    poTax: 18,
    invTax: 18,
    expectedTypes: [],
    expectedDisputed: 0,
  },
];

export const EXTRACTION_EVAL_CASES = [
  {
    id: "ext-abc-steel",
    text: `Supplier: ABC Steel Traders\nQuotation No: QT-ABC-2026-101\nDelivery Timeline: 5 days\nWarranty: 24 months\nPayment Terms: Net 30\nDelivery Charges: 10000\nGST: 18%\nTMT Steel Rod 12mm | 100 units | 5000`,
    expected: {
      supplier_name: "ABC Steel Traders",
      quotation_number: "QT-ABC-2026-101",
      delivery_days: 5,
      delivery_charges: 10000,
      item_count: 1,
    },
  },
];
