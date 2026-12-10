import { NextResponse, type NextRequest } from "next/server";
import { getOrgContext } from "@/lib/auth/context";

export async function GET(request: NextRequest) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2) return NextResponse.json({ results: [] });

  const pattern = `%${q.replace(/[%_]/g, "")}%`;
  const [suppliers, sessions, pos, invoices, docs] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name, company_name").eq("organization_id", ctx.org.id).ilike("name", pattern).limit(5),
    ctx.supabase.from("comparison_sessions").select("id, title, status").eq("organization_id", ctx.org.id).ilike("title", pattern).limit(5),
    ctx.supabase.from("purchase_orders").select("id, po_number, status").eq("organization_id", ctx.org.id).ilike("po_number", pattern).limit(5),
    ctx.supabase.from("invoices").select("id, invoice_number, status").eq("organization_id", ctx.org.id).ilike("invoice_number", pattern).limit(5),
    ctx.supabase.from("documents").select("id, file_name, doc_type").eq("organization_id", ctx.org.id).ilike("file_name", pattern).limit(5),
  ]);

  const results = [
    ...(suppliers.data ?? []).map((s) => ({ type: "Supplier", id: s.id, title: s.name, subtitle: s.company_name ?? "", href: `/suppliers/${s.id}` })),
    ...(sessions.data ?? []).map((s) => ({ type: "Quote Session", id: s.id, title: s.title, subtitle: s.status, href: `/quotes/${s.id}` })),
    ...(pos.data ?? []).map((p) => ({ type: "Purchase Order", id: p.id, title: p.po_number, subtitle: p.status, href: `/purchase/orders/${p.id}` })),
    ...(invoices.data ?? []).map((i) => ({ type: "Invoice", id: i.id, title: i.invoice_number, subtitle: i.status, href: `/purchase/invoices/${i.id}` })),
    ...(docs.data ?? []).map((d) => ({ type: "Document", id: d.id, title: d.file_name, subtitle: d.doc_type, href: `/documents` })),
  ];

  return NextResponse.json({ results });
}
