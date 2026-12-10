/**
 * Verifies the SQL migrations against an embedded PostgreSQL (PGlite) with a
 * minimal stub of Supabase's `auth` and `storage` schemas, then exercises the
 * multi-tenant RLS policies and atomic procurement operations.
 *
 *   npm run db:verify
 *
 * This does NOT replace testing on a real Supabase project, but it catches
 * syntax errors, broken references and tenant-isolation regressions early.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to authenticated;
`;

const GRANTS = `
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select, insert, delete on storage.objects to authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on all functions in schema auth to authenticated;
`;

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}`, detail ?? "");
  }
}

async function main() {
  const db = new PGlite();
  await db.exec(STUB);

  const dir = join(process.cwd(), "supabase/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  console.log("Applying migrations:");
  for (const f of files) {
    try {
      await db.exec(readFileSync(join(dir, f), "utf8"));
      console.log(`  ✓ ${f}`);
    } catch (e) {
      console.error(`  ✗ ${f}: ${(e as Error).message}`);
      process.exit(1);
    }
  }
  await db.exec(GRANTS);

  const userA = "00000000-0000-0000-0000-00000000000a";
  const userB = "00000000-0000-0000-0000-00000000000b";
  const viewer = "00000000-0000-0000-0000-00000000000c";
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
    ('${userA}', 'a@buildcore.test', '{"full_name":"Alice"}'),
    ('${userB}', 'b@other.test', '{}'),
    ('${viewer}', 'v@buildcore.test', '{}');
  `);

  const as = async <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`);
    try {
      const r = await db.query<T>(sql, params);
      return r.rows;
    } finally {
      await db.exec(`reset role;`);
    }
  };
  const expectError = async (user: string, sql: string, params: unknown[] = []) => {
    try {
      await as(user, sql, params);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };

  console.log("\nTenancy & RLS:");
  const profiles = await db.query(`select count(*)::int as c from public.profiles`);
  check("profiles auto-created by auth trigger", (profiles.rows[0] as { c: number }).c === 3);

  const [{ create_organization: orgA }] = await as<{ create_organization: string }>(userA, `select public.create_organization('BuildCore Constructions') `);
  const [{ create_organization: orgB }] = await as<{ create_organization: string }>(userB, `select public.create_organization('Other Co') `);
  check("organizations created via RPC", !!orgA && !!orgB);

  await as(userA, `insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'viewer')`, [orgA, viewer]);

  const visibleOrgsB = await as(userB, `select id from public.organizations`);
  check("user B sees only own org", visibleOrgsB.length === 1 && (visibleOrgsB[0] as { id: string }).id === orgB);

  const [sup] = await as<{ id: string }>(userA, `insert into public.suppliers (organization_id, name) values ($1, 'ABC Steel Traders') returning id`, [orgA]);
  check("admin can create supplier", !!sup?.id);

  const supB = await as(userB, `select * from public.suppliers`);
  check("user B cannot read org A suppliers", supB.length === 0);

  const crossInsert = await expectError(userB, `insert into public.suppliers (organization_id, name) values ($1, 'Injected')`, [orgA]);
  check("user B cannot insert into org A", !!crossInsert);

  const viewerInsert = await expectError(viewer, `insert into public.suppliers (organization_id, name) values ($1, 'Viewer write')`, [orgA]);
  check("viewer cannot write", !!viewerInsert);
  const viewerRead = await as(viewer, `select * from public.suppliers`);
  check("viewer can read org data", viewerRead.length === 1);

  const [supOther] = await as<{ id: string }>(userB, `insert into public.suppliers (organization_id, name) values ($1, 'B supplier') returning id`, [orgB]);
  const crossFk = await expectError(userA, `insert into public.purchase_orders (organization_id, po_number, supplier_id) values ($1, 'X-1', $2)`, [orgA, supOther.id]);
  check("composite FK blocks cross-tenant references", !!crossFk);

  const lastAdmin = await expectError(userA, `delete from public.organization_members where user_id = $1 and organization_id = $2`, [userA, orgA]);
  check("last admin cannot be removed", !!lastAdmin);

  console.log("\nProcurement operations:");
  const [{ next_document_number: poNo }] = await as<{ next_document_number: string }>(userA, `select public.next_document_number($1, 'PO')`, [orgA]);
  check("document numbering", /^PO-\d{4}-0001$/.test(poNo), poNo);

  const [po] = await as<{ id: string }>(
    userA,
    `insert into public.purchase_orders (organization_id, po_number, supplier_id, category, subtotal, tax_total, delivery_charges, total_amount, expected_delivery_date)
     values ($1, $2, $3, 'Steel', 500000, 90000, 10000, 600000, current_date + 7) returning id`,
    [orgA, poNo, sup.id],
  );
  const [poi] = await as<{ id: string }>(
    userA,
    `insert into public.purchase_order_items (organization_id, purchase_order_id, product_name, quantity, unit, unit_price, tax_pct, line_subtotal, tax_amount, line_total)
     values ($1, $2, 'TMT Steel Rod 12mm', 100, 'units', 5000, 18, 500000, 90000, 590000) returning id`,
    [orgA, po.id],
  );

  const badTransition = await expectError(userA, `select public.transition_purchase_order($1, 'received')`, [po.id]);
  check("invalid PO transition rejected", !!badTransition);
  for (const s of ["pending_approval", "approved", "ordered"]) {
    await as(userA, `select public.transition_purchase_order($1, $2::public.po_status)`, [po.id, s]);
  }
  const tx = await as<{ total: string }>(userA, `select sum(total_amount)::text as total from public.procurement_transactions where purchase_order_id = $1`, [po.id]);
  check("ledger written on order (items + delivery)", Number(tx[0].total) === 600000, tx);

  const viewerTransition = await expectError(viewer, `select public.transition_purchase_order($1, 'cancelled', 'x')`, [po.id]);
  check("viewer cannot transition PO", !!viewerTransition);

  const over = await expectError(userA, `select public.record_goods_receipt($1, current_date, $2::jsonb)`, [po.id, JSON.stringify([{ purchase_order_item_id: poi.id, quantity_received: 120 }])]);
  check("over-receipt rejected", !!over);

  await as(userA, `select public.record_goods_receipt($1, current_date, $2::jsonb, 'Partial')`, [po.id, JSON.stringify([{ purchase_order_item_id: poi.id, quantity_received: 90, quantity_damaged: 2 }])]);
  const [poAfter] = await as<{ status: string }>(userA, `select status from public.purchase_orders where id = $1`, [po.id]);
  const [poiAfter] = await as<{ received_qty: string; accepted_qty: string }>(userA, `select received_qty::text, accepted_qty::text from public.purchase_order_items where id = $1`, [poi.id]);
  check("partial receipt → partially_received", poAfter.status === "partially_received", poAfter);
  check("PO item quantities updated", Number(poiAfter.received_qty) === 90 && Number(poiAfter.accepted_qty) === 88, poiAfter);

  const cancelWithGrn = await expectError(userA, `select public.transition_purchase_order($1, 'cancelled', 'no')`, [po.id]);
  check("cannot cancel PO with GRN", !!cancelWithGrn);

  console.log("\nCopilot privacy & storage:");
  const [conv] = await as<{ id: string }>(userA, `insert into public.ai_conversations (organization_id, user_id, title) values ($1, $2, 'Test') returning id`, [orgA, userA]);
  const viewerConv = await as(viewer, `select * from public.ai_conversations where id = $1`, [conv.id]);
  check("conversations private to author", viewerConv.length === 0);

  const objOk = await expectError(userA, `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${orgA}/quotes/a.pdf`]);
  check("member can upload into own org folder", objOk === null, objOk);
  const objBad = await expectError(userB, `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${orgA}/quotes/evil.pdf`]);
  check("cannot upload into another org folder", !!objBad);
  const objRead = await as(userB, `select * from storage.objects`);
  check("cannot list another org's files", objRead.length === 0);

  const rl = await as<{ check_rate_limit: boolean }>(userA, `select public.check_rate_limit('test', 1, 60)`);
  const rl2 = await as<{ check_rate_limit: boolean }>(userA, `select public.check_rate_limit('test', 1, 60)`);
  check("rate limiter", rl[0].check_rate_limit === true && rl2[0].check_rate_limit === false);

  console.log("\nProjects & SitePulse RLS:");
  const [proj] = await as<{ id: string }>(
    userA,
    `insert into public.projects (organization_id, name, project_type, approved_budget, project_manager_id, created_by)
     values ($1, 'Commercial Tower A', 'commercial', 5000000, $2, $2) returning id`,
    [orgA, userA],
  );
  check("admin creates project", !!proj?.id);

  // Unassigned viewer in same org cannot see the project
  const unassignedView = await as(viewer, `select * from public.projects where id = $1`, [proj.id]);
  check("unassigned org member cannot view project", unassignedView.length === 0);

  // Assign viewer as site_engineer on the project -> now can view project, upload photos, and submit daily reports
  await as(
    userA,
    `insert into public.project_members (organization_id, project_id, user_id, role) values ($1, $2, $3, 'site_engineer')`,
    [orgA, proj.id, viewer],
  );
  const assignedView = await as(viewer, `select * from public.projects where id = $1`, [proj.id]);
  check("assigned site engineer can view project", assignedView.length === 1);

  const [photo] = await as<{ id: string }>(
    viewer,
    `insert into public.site_photos (organization_id, project_id, storage_path, file_name, mime_type, size_bytes, work_category, uploaded_by)
     values ($1, $2, $3, 'site1.jpg', 'image/jpeg', 12000, 'structural', $4) returning id`,
    [orgA, proj.id, `${orgA}/${proj.id}/site1.jpg`, viewer],
  );
  check("assigned site engineer can upload site photo", !!photo?.id);

  const [report] = await as<{ id: string }>(
    viewer,
    `insert into public.daily_site_reports (organization_id, project_id, submitted_by, status, work_completed)
     values ($1, $2, $3, 'submitted', 'Completed column rebar') returning id`,
    [orgA, proj.id, viewer],
  );
  check("assigned site engineer can submit daily report", !!report?.id);

  const otherOrgReports = await as(userB, `select * from public.daily_site_reports`);
  check("other org cannot read site reports", otherOrgReports.length === 0);

  console.log(failures === 0 ? "\nAll database checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
