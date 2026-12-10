import test from "node:test";
import assert from "node:assert/strict";
import { createLocalSupabaseClient, DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD } from "../supabase/local-pg";

function makeClient() {
  const jar = new Map<string, string>();
  return createLocalSupabaseClient({
    get: (k) => jar.get(k),
    set: (k, v) => jar.set(k, v),
    delete: (k) => jar.delete(k),
  });
}

test("Local Embedded PostgreSQL: demo workspace seeded, joins work, RLS isolates tenants", async () => {
  const demoClient = makeClient();
  const signIn = await demoClient.auth.signInWithPassword({
    email: DEMO_ADMIN_EMAIL,
    password: DEMO_ADMIN_PASSWORD,
  });
  assert.equal(signIn.error, null);
  assert.ok(signIn.data.user?.id);

  // Membership + organization join
  const { data: members, error: mErr } = await demoClient
    .from("organization_members")
    .select("role, organization:organizations(*)")
    .eq("user_id", signIn.data.user!.id);
  assert.equal(mErr, null);
  const memberList = members as { role: string; organization: { id: string; name: string } }[];
  assert.equal(memberList.length, 1);
  assert.equal(memberList[0].organization.name, "BuildCore Constructions");
  const orgId = memberList[0].organization.id;

  // Quotations with nested items + supplier join
  const { data: quotes, error: qErr } = await demoClient
    .from("quotations")
    .select("*, items:quotation_items(*), supplier:suppliers(name)")
    .eq("organization_id", orgId);
  assert.equal(qErr, null);
  const quoteList = quotes as { items: unknown[]; supplier: { name: string } }[];
  assert.equal(quoteList.length, 3);
  assert.equal(quoteList[0].items.length, 1);
  assert.ok(quoteList[0].supplier.name.length > 0);

  // Invoices + discrepancy check
  const { data: invs } = await demoClient
    .from("invoices")
    .select("id, invoice_number, match_status, disputed_amount, po:purchase_orders(po_number), discrepancies:invoice_discrepancies(type, disputed_amount)")
    .eq("organization_id", orgId);
  const invList = invs as { invoice_number: string; match_status: string; disputed_amount: unknown; po: { po_number: string }; discrepancies: { type: string }[] }[];
  assert.equal(invList.length, 1);
  assert.equal(invList[0].match_status, "discrepancy");
  assert.equal(Number(invList[0].disputed_amount), 59000);
  assert.ok(invList[0].po.po_number.startsWith("PO-"));
  assert.equal(invList[0].discrepancies[0].type, "received_quantity_mismatch");

  // Second user signup -> isolated via PostgreSQL RLS
  const user2Client = makeClient();
  const uniqueEmail = `test-${Date.now()}@othercorp.test`;
  const signUp = await user2Client.auth.signUp({
    email: uniqueEmail,
    password: "password123",
    options: { data: { full_name: "Test User" } },
  });
  assert.equal(signUp.error, null);
  const { data: leakedSuppliers } = await user2Client.from("suppliers").select("*");
  assert.equal((leakedSuppliers as unknown[]).length, 0);
});
