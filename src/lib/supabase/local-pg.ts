import { PGlite } from "@electric-sql/pglite";
import { createHash, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { calculateOrderTotals } from "@/lib/services/finance";
import { DEFAULT_WEIGHTS, normalizeProductName, scoreQuotations } from "@/lib/services/comparison";
import { runThreeWayMatch } from "@/lib/services/reconciliation";
import type { Invoice, InvoiceItem, PurchaseOrder, PurchaseOrderItem, Quotation, QuotationItem } from "@/lib/types";
import { decodeLocalSession, encodeLocalSession, LOCAL_SESSION_COOKIE, type LocalSessionUser } from "./local-session";

export const DEMO_ADMIN_EMAIL = "demo@procuvia.ai";
export const DEMO_ADMIN_PASSWORD = "procuvia123";

interface ColumnMeta {
  dataType: string;
  udtName: string;
}

interface RelationDef {
  kind: "many-to-one" | "one-to-many";
  fromCol: string;
  toCol: string;
}

const RELATIONS: Record<string, Record<string, RelationDef>> = {
  organization_members: {
    organizations: { kind: "many-to-one", fromCol: "organization_id", toCol: "id" },
    profiles: { kind: "many-to-one", fromCol: "user_id", toCol: "id" },
  },
  comparison_sessions: {
    quotations: { kind: "one-to-many", fromCol: "id", toCol: "session_id" },
    comparison_results: { kind: "one-to-many", fromCol: "id", toCol: "session_id" },
  },
  quotations: {
    quotation_items: { kind: "one-to-many", fromCol: "id", toCol: "quotation_id" },
    suppliers: { kind: "many-to-one", fromCol: "supplier_id", toCol: "id" },
    comparison_sessions: { kind: "many-to-one", fromCol: "session_id", toCol: "id" },
  },
  purchase_orders: {
    suppliers: { kind: "many-to-one", fromCol: "supplier_id", toCol: "id" },
    purchase_order_items: { kind: "one-to-many", fromCol: "id", toCol: "purchase_order_id" },
    goods_receipts: { kind: "one-to-many", fromCol: "id", toCol: "purchase_order_id" },
  },
  goods_receipts: {
    purchase_orders: { kind: "many-to-one", fromCol: "purchase_order_id", toCol: "id" },
    suppliers: { kind: "many-to-one", fromCol: "supplier_id", toCol: "id" },
    goods_receipt_items: { kind: "one-to-many", fromCol: "id", toCol: "goods_receipt_id" },
  },
  invoices: {
    purchase_orders: { kind: "many-to-one", fromCol: "purchase_order_id", toCol: "id" },
    suppliers: { kind: "many-to-one", fromCol: "supplier_id", toCol: "id" },
    invoice_items: { kind: "one-to-many", fromCol: "id", toCol: "invoice_id" },
    invoice_discrepancies: { kind: "one-to-many", fromCol: "id", toCol: "invoice_id" },
  },
  ai_conversations: {
    ai_messages: { kind: "one-to-many", fromCol: "id", toCol: "conversation_id" },
  },
  ai_executions: {
    ai_execution_steps: { kind: "one-to-many", fromCol: "id", toCol: "execution_id" },
  },
  eval_runs: {
    eval_results: { kind: "one-to-many", fromCol: "id", toCol: "run_id" },
  },
};

const AUTH_STORAGE_STUB = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password_hash text,
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  created_at timestamptz not null default now()
);
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to authenticated;
`;

const POST_MIGRATION_GRANTS = `
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select, insert, delete on storage.objects to authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on all functions in schema auth to authenticated;
`;

function hashPassword(password: string): string {
  const salt = "procuvia-local-salt-v1";
  return scryptSync(password, salt, 32).toString("hex");
}

function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const computed = Buffer.from(hashPassword(password), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

interface LocalPgState {
  db: PGlite;
  columns: Map<string, Map<string, ColumnMeta>>;
  queue: Promise<unknown>;
}

const globalForPg = globalThis as unknown as { __procuviaLocalPgPromise?: Promise<LocalPgState> };

const BASE_LOCAL_DIR = process.env.VERCEL ? "/tmp/procuvia-local-data" : join(process.cwd(), ".local-data");

async function initLocalPg(): Promise<LocalPgState> {
  const dataDir = join(BASE_LOCAL_DIR, "pgdata");
  mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(dataDir);

  const check = await db.query<{ reg: string | null }>(`select to_regclass('public.organizations')::text as reg`);
  const needsInit = !check.rows[0]?.reg;

  if (needsInit) {
    await db.exec(AUTH_STORAGE_STUB);
    const migDir = join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(migDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const f of files) {
      await db.exec(readFileSync(join(migDir, f), "utf8"));
    }
    await db.exec(POST_MIGRATION_GRANTS);
  } else {
    // Ensure grants are intact across restarts
    await db.exec(POST_MIGRATION_GRANTS);
  }

  const colRes = await db.query<{ table_name: string; column_name: string; data_type: string; udt_name: string }>(
    `select table_name, column_name, data_type, udt_name
     from information_schema.columns
     where table_schema = 'public'`,
  );
  const columns = new Map<string, Map<string, ColumnMeta>>();
  for (const r of colRes.rows) {
    let tbl = columns.get(r.table_name);
    if (!tbl) {
      tbl = new Map();
      columns.set(r.table_name, tbl);
    }
    tbl.set(r.column_name, { dataType: r.data_type, udtName: r.udt_name });
  }

  const state: LocalPgState = { db, columns, queue: Promise.resolve() };

  if (needsInit) {
    await seedDefaultDemoWorkspace(state);
  }

  return state;
}

export function getLocalPg(): Promise<LocalPgState> {
  if (!globalForPg.__procuviaLocalPgPromise) {
    globalForPg.__procuviaLocalPgPromise = initLocalPg().catch((err) => {
      globalForPg.__procuviaLocalPgPromise = undefined;
      throw err;
    });
  }
  return globalForPg.__procuviaLocalPgPromise;
}

/** Serialize operations on the single PGlite connection so role/JWT GUC never races. */
async function runExclusive<T>(state: LocalPgState, fn: () => Promise<T>): Promise<T> {
  const prev = state.queue;
  let release!: () => void;
  state.queue = new Promise<void>((res) => {
    release = res;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function runAsAuthenticated<T>(state: LocalPgState, userId: string | null, fn: () => Promise<T>): Promise<T> {
  return runExclusive(state, async () => {
    const safeUid = userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : "";
    await state.db.exec(`reset role; select set_config('request.jwt.claim.sub', '${safeUid}', false); set role authenticated;`);
    try {
      return await fn();
    } finally {
      await state.db.exec(`reset role;`);
    }
  });
}

function normalizeRow(state: LocalPgState, table: string, row: Record<string, unknown>): Record<string, unknown> {
  const tblMeta = state.columns.get(table);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v instanceof Date) {
      const col = tblMeta?.get(k);
      out[k] = col?.dataType === "date" ? v.toISOString().slice(0, 10) : v.toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

function splitTopLevelCommas(spec: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of spec) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

interface ParsedRelation {
  alias: string;
  targetTable: string;
  innerSpec: string;
}

function parseSelectSpec(spec: string): { scalarCols: string[]; relations: ParsedRelation[] } {
  const tokens = splitTopLevelCommas(spec || "*");
  const scalarCols: string[] = [];
  const relations: ParsedRelation[] = [];

  for (const tok of tokens) {
    const relMatch = tok.match(/^(?:([a-zA-Z0-9_]+)\s*:\s*)?([a-zA-Z0-9_]+)\s*\(([\s\S]*)\)$/);
    if (relMatch) {
      const targetTable = relMatch[2];
      const alias = relMatch[1] || targetTable;
      relations.push({ alias, targetTable, innerSpec: relMatch[3].trim() || "*" });
    } else {
      scalarCols.push(tok.trim());
    }
  }

  if (scalarCols.length === 0) scalarCols.push("*");
  return { scalarCols, relations };
}

function quoteIdent(id: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(id)) throw new Error(`Invalid SQL identifier: ${id}`);
  return `"${id}"`;
}

type FilterFn = (params: unknown[]) => string;

class LocalQueryBuilder {
  private statePromise: Promise<LocalPgState>;
  private userId: string | null;
  private table: string;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private selectSpec = "*";
  private shouldReturnRows = false;
  private payload: Record<string, unknown>[] = [];
  private updatePatch: Record<string, unknown> = {};
  private onConflictCols: string | null = null;
  private filters: FilterFn[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private limitVal: number | null = null;
  private cardinality: "many" | "single" | "maybeSingle" = "many";

  constructor(statePromise: Promise<LocalPgState>, userId: string | null, table: string) {
    this.statePromise = statePromise;
    this.userId = userId;
    this.table = table;
  }

  select(spec = "*") {
    this.selectSpec = spec;
    this.shouldReturnRows = true;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = "insert";
    this.payload = Array.isArray(values) ? values : [values];
    return this;
  }

  update(patch: Record<string, unknown>) {
    this.op = "update";
    this.updatePatch = patch;
    return this;
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = Array.isArray(values) ? values : [values];
    this.onConflictCols = opts?.onConflict ?? null;
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((params) => {
      if (val === null) return `${quoteIdent(col)} is null`;
      params.push(val);
      return `${quoteIdent(col)} = $${params.length}`;
    });
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push((params) => {
      if (val === null) return `${quoteIdent(col)} is not null`;
      params.push(val);
      return `${quoteIdent(col)} <> $${params.length}`;
    });
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push((params) => {
      params.push(val);
      return `${quoteIdent(col)} < $${params.length}`;
    });
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push((params) => {
      params.push(val);
      return `${quoteIdent(col)} <= $${params.length}`;
    });
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push((params) => {
      params.push(val);
      return `${quoteIdent(col)} > $${params.length}`;
    });
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((params) => {
      params.push(val);
      return `${quoteIdent(col)} >= $${params.length}`;
    });
    return this;
  }

  ilike(col: string, pattern: string) {
    this.filters.push((params) => {
      params.push(pattern);
      return `${quoteIdent(col)} ilike $${params.length}`;
    });
    return this;
  }

  in(col: string, arr: unknown[]) {
    this.filters.push((params) => {
      if (!arr || arr.length === 0) return "false";
      params.push(arr);
      return `${quoteIdent(col)} = any($${params.length})`;
    });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(n));
    return this;
  }

  single() {
    this.cardinality = "single";
    return this;
  }

  maybeSingle() {
    this.cardinality = "maybeSingle";
    return this;
  }

  // Make builder awaitable like Supabase PostgrestBuilder
  then<TResult1 = { data: unknown; error: { message: string; code?: string } | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: { message: string; code?: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private prepareValue(state: LocalPgState, col: string, val: unknown, params: unknown[]): string {
    if (val === undefined || val === null) {
      params.push(null);
      return `$${params.length}`;
    }
    const meta = state.columns.get(this.table)?.get(col);
    if (meta?.dataType === "jsonb" || meta?.dataType === "json") {
      params.push(JSON.stringify(val));
      return `$${params.length}::jsonb`;
    }
    params.push(val);
    return `$${params.length}`;
  }

  private buildWhere(params: unknown[]): string {
    if (this.filters.length === 0) return "";
    return " where " + this.filters.map((f) => f(params)).join(" and ");
  }

  private async hydrateRelations(
    state: LocalPgState,
    parentTable: string,
    rows: Record<string, unknown>[],
    relations: ParsedRelation[],
  ) {
    if (rows.length === 0 || relations.length === 0) return;

    for (const rel of relations) {
      const def = RELATIONS[parentTable]?.[rel.targetTable];
      if (!def) {
        for (const r of rows) r[rel.alias] = null;
        continue;
      }

      const keys = Array.from(new Set(rows.map((r) => r[def.fromCol]).filter((v) => v !== null && v !== undefined)));
      if (keys.length === 0) {
        for (const r of rows) r[rel.alias] = def.kind === "one-to-many" ? [] : null;
        continue;
      }

      const nested = parseSelectSpec(rel.innerSpec);
      const wantAll = nested.scalarCols.includes("*");
      const targetCols = wantAll
        ? "*"
        : Array.from(new Set([...nested.scalarCols, def.toCol]))
            .map(quoteIdent)
            .join(", ");

      const res = await state.db.query<Record<string, unknown>>(
        `select ${targetCols} from public.${quoteIdent(rel.targetTable)} where ${quoteIdent(def.toCol)} = any($1)`,
        [keys],
      );
      const childRows = res.rows.map((cr) => normalizeRow(state, rel.targetTable, cr));

      if (nested.relations.length > 0) {
        await this.hydrateRelations(state, rel.targetTable, childRows, nested.relations);
      }

      const stripToCol = !wantAll && !nested.scalarCols.includes(def.toCol);

      if (def.kind === "many-to-one") {
        const byKey = new Map<unknown, Record<string, unknown>>();
        for (const cr of childRows) {
          const k = cr[def.toCol];
          const copy = { ...cr };
          if (stripToCol) delete copy[def.toCol];
          byKey.set(k, copy);
        }
        for (const r of rows) {
          r[rel.alias] = byKey.get(r[def.fromCol]) ?? null;
        }
      } else {
        const byKey = new Map<unknown, Record<string, unknown>[]>();
        for (const cr of childRows) {
          const k = cr[def.toCol];
          const copy = { ...cr };
          if (stripToCol) delete copy[def.toCol];
          const arr = byKey.get(k) ?? [];
          arr.push(copy);
          byKey.set(k, arr);
        }
        for (const r of rows) {
          r[rel.alias] = byKey.get(r[def.fromCol]) ?? [];
        }
      }
    }
  }

  private async execute(): Promise<{ data: unknown; error: { message: string; code?: string } | null }> {
    const state = await this.statePromise;
    try {
      const data = await runAsAuthenticated(state, this.userId, async () => {
        const tbl = `public.${quoteIdent(this.table)}`;
        const parsed = parseSelectSpec(this.selectSpec);
        const wantAll = parsed.scalarCols.includes("*");

        // Ensure needed FK columns for relations are fetched and stripped afterward if not requested
        const extraFkCols: string[] = [];
        if (!wantAll && parsed.relations.length > 0) {
          for (const rel of parsed.relations) {
            const def = RELATIONS[this.table]?.[rel.targetTable];
            if (def && !parsed.scalarCols.includes(def.fromCol)) {
              extraFkCols.push(def.fromCol);
            }
          }
        }
        const selectSqlCols = wantAll
          ? "*"
          : Array.from(new Set([...parsed.scalarCols, ...extraFkCols]))
              .map(quoteIdent)
              .join(", ");

        let rawRows: Record<string, unknown>[] = [];

        if (this.op === "select") {
          const params: unknown[] = [];
          let sql = `select ${selectSqlCols} from ${tbl}${this.buildWhere(params)}`;
          if (this.orders.length > 0) {
            sql += " order by " + this.orders.map((o) => `${quoteIdent(o.col)} ${o.asc ? "asc" : "desc"}`).join(", ");
          }
          if (this.limitVal !== null) sql += ` limit ${this.limitVal}`;
          const res = await state.db.query<Record<string, unknown>>(sql, params);
          rawRows = res.rows;
        } else if (this.op === "insert" || this.op === "upsert") {
          if (this.payload.length === 0) return [];
          const colNames = Array.from(new Set(this.payload.flatMap((r) => Object.keys(r).filter((k) => r[k] !== undefined))));
          const params: unknown[] = [];
          const valueTuples = this.payload.map(
            (row) => "(" + colNames.map((c) => this.prepareValue(state, c, row[c], params)).join(", ") + ")",
          );
          let sql = `insert into ${tbl} (${colNames.map(quoteIdent).join(", ")}) values ${valueTuples.join(", ")}`;
          if (this.op === "upsert" && this.onConflictCols) {
            const conflictCols = this.onConflictCols
              .split(",")
              .map((c) => quoteIdent(c.trim()))
              .join(", ");
            const updateCols = colNames.filter((c) => !this.onConflictCols!.split(",").map((x) => x.trim()).includes(c));
            if (updateCols.length > 0) {
              sql += ` on conflict (${conflictCols}) do update set ` + updateCols.map((c) => `${quoteIdent(c)} = excluded.${quoteIdent(c)}`).join(", ");
            } else {
              sql += ` on conflict (${conflictCols}) do nothing`;
            }
          }
          if (this.shouldReturnRows) sql += ` returning ${selectSqlCols}`;
          const res = await state.db.query<Record<string, unknown>>(sql, params);
          if (!this.shouldReturnRows) return null;
          rawRows = res.rows;
        } else if (this.op === "update") {
          const entries = Object.entries(this.updatePatch).filter(([, v]) => v !== undefined);
          if (entries.length === 0) return this.shouldReturnRows ? [] : null;
          const params: unknown[] = [];
          const sets = entries.map(([col, val]) => `${quoteIdent(col)} = ${this.prepareValue(state, col, val, params)}`);
          let sql = `update ${tbl} set ${sets.join(", ")}${this.buildWhere(params)}`;
          if (this.shouldReturnRows) sql += ` returning ${selectSqlCols}`;
          const res = await state.db.query<Record<string, unknown>>(sql, params);
          if (!this.shouldReturnRows) return null;
          rawRows = res.rows;
        } else if (this.op === "delete") {
          const params: unknown[] = [];
          let sql = `delete from ${tbl}${this.buildWhere(params)}`;
          if (this.shouldReturnRows) sql += ` returning ${selectSqlCols}`;
          const res = await state.db.query<Record<string, unknown>>(sql, params);
          if (!this.shouldReturnRows) return null;
          rawRows = res.rows;
        }

        const rows = rawRows.map((r) => normalizeRow(state, this.table, r));
        if (parsed.relations.length > 0) {
          await this.hydrateRelations(state, this.table, rows, parsed.relations);
          for (const fk of extraFkCols) {
            for (const r of rows) delete r[fk];
          }
        }

        if (this.cardinality === "single") {
          if (rows.length === 0) throw new Error("Row not found");
          return rows[0];
        }
        if (this.cardinality === "maybeSingle") {
          return rows[0] ?? null;
        }
        return rows;
      });

      return { data, error: null };
    } catch (e) {
      const err = e as { message?: string; code?: string };
      return { data: null, error: { message: err.message ?? String(e), code: err.code } };
    }
  }
}

export interface CookieAdapter {
  get: (name: string) => string | undefined;
  set: (name: string, value: string, maxAge?: number) => void;
  delete: (name: string) => void;
}

export function createLocalSupabaseClient(cookieAdapter: CookieAdapter, preResolvedState?: LocalPgState) {
  const statePromise = preResolvedState ? Promise.resolve(preResolvedState) : getLocalPg();

  const currentUser = (): LocalSessionUser | null => decodeLocalSession(cookieAdapter.get(LOCAL_SESSION_COOKIE));

  return {
    from(table: string) {
      return new LocalQueryBuilder(statePromise, currentUser()?.id ?? null, table);
    },

    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      const state = await statePromise;
      const uid = currentUser()?.id ?? null;
      try {
        const data = await runAsAuthenticated(state, uid, async () => {
          if (fnName === "create_organization") {
            const r = await state.db.query<{ res: string }>(
              `select public.create_organization($1::text, $2::text, $3::text, $4::text, $5::boolean) as res`,
              [
                args.p_name ?? null,
                args.p_industry ?? null,
                args.p_country ?? "India",
                args.p_currency ?? "INR",
                Boolean(args.p_is_demo),
              ],
            );
            return r.rows[0]?.res ?? null;
          }
          if (fnName === "accept_pending_invitations") {
            const r = await state.db.query<{ res: number }>(`select public.accept_pending_invitations() as res`);
            return r.rows[0]?.res ?? 0;
          }
          if (fnName === "next_document_number") {
            const r = await state.db.query<{ res: string }>(
              `select public.next_document_number($1::uuid, $2::text) as res`,
              [args.p_org, args.p_prefix],
            );
            return r.rows[0]?.res ?? null;
          }
          if (fnName === "transition_purchase_order") {
            const r = await state.db.query<{ res: Record<string, unknown> }>(
              `select row_to_json(public.transition_purchase_order($1::uuid, $2::public.po_status, $3::text)) as res`,
              [args.p_po, args.p_to, args.p_comment ?? null],
            );
            return r.rows[0]?.res ?? null;
          }
          if (fnName === "record_goods_receipt") {
            const r = await state.db.query<{ res: string }>(
              `select public.record_goods_receipt($1::uuid, $2::date, $3::jsonb, $4::text, $5::text, $6::uuid, $7::boolean) as res`,
              [
                args.p_po,
                args.p_receipt_date,
                JSON.stringify(args.p_items ?? []),
                args.p_notes ?? null,
                args.p_delivery_note_ref ?? null,
                args.p_document_id ?? null,
                Boolean(args.p_is_demo),
              ],
            );
            return r.rows[0]?.res ?? null;
          }
          if (fnName === "check_rate_limit") {
            const r = await state.db.query<{ res: boolean }>(
              `select public.check_rate_limit($1::text, $2::integer, $3::integer) as res`,
              [args.p_bucket, args.p_limit, args.p_window_seconds],
            );
            return r.rows[0]?.res ?? true;
          }
          throw new Error(`Unsupported RPC function: ${fnName}`);
        });
        return { data, error: null };
      } catch (e) {
        const err = e as { message?: string; code?: string };
        return { data: null, error: { message: err.message ?? String(e), code: err.code } };
      }
    },

    storage: {
      from(bucket: string) {
        return {
          async upload(storagePath: string, buffer: Buffer | Uint8Array) {
            const state = await statePromise;
            const uid = currentUser()?.id ?? null;
            try {
              await runAsAuthenticated(state, uid, async () => {
                await state.db.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [bucket, storagePath]);
              });
              const fullPath = join(BASE_LOCAL_DIR, "storage", bucket, storagePath);
              mkdirSync(dirname(fullPath), { recursive: true });
              writeFileSync(fullPath, Buffer.from(buffer));
              return { data: { path: storagePath }, error: null };
            } catch (e) {
              const err = e as { message?: string };
              return { data: null, error: { message: err.message ?? String(e) } };
            }
          },
          async download(storagePath: string) {
            const fullPath = join(BASE_LOCAL_DIR, "storage", bucket, storagePath);
            if (!existsSync(fullPath)) return { data: null, error: { message: "File not found" } };
            const buf = readFileSync(fullPath);
            return { data: new Blob([buf]), error: null };
          },
        };
      },
    },

    auth: {
      async getUser() {
        const sessionUser = currentUser();
        if (!sessionUser) return { data: { user: null }, error: null };
        const state = await statePromise;
        const found = await runExclusive(state, async () => {
          const r = await state.db.query<{ id: string; email: string }>(`select id, email from auth.users where id = $1`, [
            sessionUser.id,
          ]);
          return r.rows[0] ?? null;
        });
        if (!found) return { data: { user: null }, error: null };
        return { data: { user: { id: found.id, email: found.email } }, error: null };
      },

      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const state = await statePromise;
        const user = await runExclusive(state, async () => {
          const r = await state.db.query<{ id: string; email: string; password_hash: string | null }>(
            `select id, email, password_hash from auth.users where lower(email) = lower($1)`,
            [email.trim()],
          );
          return r.rows[0] ?? null;
        });
        if (!user || !verifyPassword(password, user.password_hash)) {
          return { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
        }
        const token = encodeLocalSession({ id: user.id, email: user.email });
        cookieAdapter.set(LOCAL_SESSION_COOKIE, token, 60 * 60 * 24 * 30);
        return { data: { user: { id: user.id, email: user.email }, session: { access_token: token } }, error: null };
      },

      async signUp({
        email,
        password,
        options,
      }: {
        email: string;
        password: string;
        options?: { data?: Record<string, unknown> };
      }) {
        const state = await statePromise;
        const cleanEmail = email.trim().toLowerCase();
        const pwHash = hashPassword(password);
        try {
          const created = await runExclusive(state, async () => {
            const existing = await state.db.query<{ id: string }>(`select id from auth.users where lower(email) = $1`, [cleanEmail]);
            if (existing.rows.length > 0) throw new Error("An account with this email already exists.");
            const id = randomUUID();
            await state.db.query(
              `insert into auth.users (id, email, password_hash, raw_user_meta_data) values ($1, $2, $3, $4::jsonb)`,
              [id, cleanEmail, pwHash, JSON.stringify(options?.data ?? {})],
            );
            return { id, email: cleanEmail };
          });
          const token = encodeLocalSession(created);
          cookieAdapter.set(LOCAL_SESSION_COOKIE, token, 60 * 60 * 24 * 30);
          return { data: { user: created, session: { access_token: token } }, error: null };
        } catch (e) {
          return { data: { user: null, session: null }, error: { message: e instanceof Error ? e.message : String(e) } };
        }
      },

      async signOut() {
        cookieAdapter.delete(LOCAL_SESSION_COOKIE);
        return { error: null };
      },

      async resetPasswordForEmail() {
        return { data: {}, error: null };
      },

      async updateUser({ password }: { password: string }) {
        const sessionUser = currentUser();
        if (!sessionUser) return { data: { user: null }, error: { message: "Not signed in" } };
        const state = await statePromise;
        await runExclusive(state, async () => {
          await state.db.query(`update auth.users set password_hash = $1 where id = $2`, [hashPassword(password), sessionUser.id]);
        });
        return { data: { user: sessionUser }, error: null };
      },

      async exchangeCodeForSession() {
        return { data: {}, error: null };
      },
    },
  };
}

/**
 * Seeds the default BuildCore Constructions demo workspace on first boot so
 * local evaluation works out-of-the-box with realistic, relational data.
 */
async function seedDefaultDemoWorkspace(state: LocalPgState) {
  const demoUserId = createHash("md5").update(DEMO_ADMIN_EMAIL).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

  await runExclusive(state, async () => {
    await state.db.query(
      `insert into auth.users (id, email, password_hash, raw_user_meta_data)
       values ($1, $2, $3, $4::jsonb)
       on conflict (email) do nothing`,
      [demoUserId, DEMO_ADMIN_EMAIL, hashPassword(DEMO_ADMIN_PASSWORD), JSON.stringify({ full_name: "Arjun Mehta" })],
    );
    await state.db.query(`update public.profiles set job_title = 'Head of Procurement' where id = $1`, [demoUserId]);
  });

  const memCookie = new Map<string, string>();
  memCookie.set(LOCAL_SESSION_COOKIE, encodeLocalSession({ id: demoUserId, email: DEMO_ADMIN_EMAIL }));
  const client = createLocalSupabaseClient(
    {
      get: (k) => memCookie.get(k),
      set: (k, v) => memCookie.set(k, v),
      delete: (k) => memCookie.delete(k),
    },
    state,
  );

  const { data: orgIdRaw } = await client.rpc("create_organization", {
    p_name: "BuildCore Constructions",
    p_industry: "Construction & Infrastructure",
    p_country: "India",
    p_currency: "INR",
    p_is_demo: true,
  });
  const orgId = orgIdRaw as string;
  if (!orgId) return;

  const { data: suppliersRaw } = await client
    .from("suppliers")
    .insert([
      {
        organization_id: orgId,
        name: "ABC Steel Traders",
        company_name: "ABC Steel Traders Pvt. Ltd.",
        contact_person: "Rajesh Verma",
        email: "sales@abcsteel.example.com",
        phone: "+91 98201 11223",
        city: "Mumbai",
        country: "India",
        categories: ["Steel", "Structural"],
        tax_id: "27AABCA1234F1Z5",
        payment_terms: "Net 30",
        is_demo: true,
        created_by: demoUserId,
      },
      {
        organization_id: orgId,
        name: "Prime Metals",
        company_name: "Prime Metals & Alloys LLP",
        contact_person: "Suresh Nair",
        email: "quotes@primemetals.example.com",
        phone: "+91 98450 22334",
        city: "Pune",
        country: "India",
        categories: ["Steel", "Cement"],
        tax_id: "27AABCP5678G1Z2",
        payment_terms: "Net 15",
        is_demo: true,
        created_by: demoUserId,
      },
      {
        organization_id: orgId,
        name: "National Steel Suppliers",
        company_name: "National Steel & Infra Corp.",
        contact_person: "Anita Deshmukh",
        email: "orders@nationalsteel.example.com",
        phone: "+91 98111 33445",
        city: "Bengaluru",
        country: "India",
        categories: ["Steel", "Aggregates", "Cement"],
        tax_id: "29AABCN9012H1Z8",
        payment_terms: "Net 45",
        is_demo: true,
        created_by: demoUserId,
      },
    ])
    .select("*");

  const suppliers = (suppliersRaw ?? []) as { id: string; name: string }[];
  const abc = suppliers.find((s) => s.name === "ABC Steel Traders")!;
  const prime = suppliers.find((s) => s.name === "Prime Metals")!;
  const national = suppliers.find((s) => s.name === "National Steel Suppliers")!;

  const { data: sessionRaw } = await client
    .from("comparison_sessions")
    .insert({
      organization_id: orgId,
      title: "Tower B — TMT Steel Rod 12mm (100 units)",
      description: "Q4 structural reinforcement steel procurement for BuildCore Tower B.",
      category: "Steel",
      project: "Tower B",
      status: "approved",
      criteria_weights: DEFAULT_WEIGHTS,
      is_demo: true,
      created_by: demoUserId,
    })
    .select("*")
    .single();
  const session = sessionRaw as { id: string };

  const quoteSpecs = [
    {
      sup: abc,
      num: "QT-ABC-2026-101",
      prod: "TMT Steel Rod 12mm",
      price: 5000,
      delivery: 10000,
      days: 5,
      warranty: "24 months structural warranty",
      wMonths: 24,
      terms: "Net 30",
      pDays: 30,
      status: "approved",
    },
    {
      sup: prime,
      num: "QT-PM-2026-204",
      prod: "Reinforcement Bar 12 MM",
      price: 4800,
      delivery: 20000,
      days: 10,
      warranty: "12 months warranty",
      wMonths: 12,
      terms: "Net 15",
      pDays: 15,
      status: "verified",
    },
    {
      sup: national,
      num: "QT-NSS-2026-089",
      prod: "Steel Reinforcement Rod - 12mm",
      price: 5100,
      delivery: 0,
      days: 4,
      warranty: "24 months structural warranty",
      wMonths: 24,
      terms: "Net 45",
      pDays: 45,
      status: "verified",
    },
  ];

  let abcQuoteId = "";
  const seededQuotes: (Quotation & { items: QuotationItem[]; supplier_name: string })[] = [];

  for (const qs of quoteSpecs) {
    const { lines, totals } = calculateOrderTotals([{ quantity: 100, unitPrice: qs.price, taxPct: 18 }], qs.delivery, 0);
    const { data: qRaw } = await client
      .from("quotations")
      .insert({
        organization_id: orgId,
        session_id: session.id,
        supplier_id: qs.sup.id,
        supplier_name_raw: qs.sup.name,
        quotation_number: qs.num,
        quotation_date: "2026-11-18",
        currency: "INR",
        subtotal: totals.subtotal,
        discount_total: 0,
        tax_total: totals.taxTotal,
        delivery_charges: totals.deliveryCharges,
        other_charges: 0,
        total_amount: totals.totalAmount,
        delivery_days: qs.days,
        delivery_timeline: `${qs.days} business days`,
        warranty: qs.warranty,
        warranty_months: qs.wMonths,
        payment_terms: qs.terms,
        payment_days: qs.pDays,
        status: qs.status,
        extraction_method: "manual",
        is_demo: true,
        created_by: demoUserId,
      })
      .select("*")
      .single();
    const q = qRaw as Quotation;
    if (qs.sup.id === abc.id) abcQuoteId = q.id;
    const norm = normalizeProductName(qs.prod);
    const { data: qiRaw } = await client
      .from("quotation_items")
      .insert({
        organization_id: orgId,
        quotation_id: q.id,
        line_no: 1,
        product_name: qs.prod,
        normalized_key: norm.canonicalKey,
        specs: { dimensions: norm.dimensions, grade: "FE500D" },
        quantity: 100,
        unit: "units",
        unit_price: qs.price,
        discount_pct: 0,
        discount_amount: 0,
        tax_pct: 18,
        line_total: lines[0].lineTotal,
      })
      .select("*")
      .single();
    seededQuotes.push({ ...q, items: [qiRaw as QuotationItem], supplier_name: qs.sup.name });
  }

  // Save initial deterministic comparison result so Quote Session detail page has recommendation ready
  const scores = scoreQuotations(seededQuotes, DEFAULT_WEIGHTS);
  const top = scores[0];
  await client.from("comparison_results").insert({
    organization_id: orgId,
    session_id: session.id,
    weights: DEFAULT_WEIGHTS,
    scores,
    product_matches: [],
    recommended_quotation_id: abcQuoteId,
    recommended_supplier_id: abc.id,
    summary: `Recommended: ABC Steel Traders (Balanced Cost, 5-day Delivery & 24-Month Warranty)`,
    explanation: `While Prime Metals offers a slightly lower landed cost (INR 5,86,400 vs INR 6,00,000), ABC Steel Traders delivers in half the time (5 days vs 10 days), provides double the structural warranty (24 months vs 12 months), and offers Net 30 payment terms instead of Net 15 (top score ${top?.scores.weightedTotal ?? 88}/100).`,
    advantages: [
      "Fast 5-day delivery timeline aligned with Tower B pouring schedule",
      "24-month structural warranty (double Prime Metals' 12-month coverage)",
      "Net 30 credit terms vs Prime Metals' Net 15",
    ],
    disadvantages: ["INR 13,600 higher landed cost than Prime Metals (2.3% premium)"],
    risks: ["Ensure mill test certificates (Fe500D) are verified upon gate delivery"],
    evidence: [
      { quote_ref: "QT-ABC-2026-101 (ABC Steel)", claim: "INR 6,00,000 landed cost · 5d delivery · 24m warranty · Net 30" },
      { quote_ref: "QT-PM-2026-204 (Prime Metals)", claim: "INR 5,86,400 landed cost · 10d delivery · 12m warranty · Net 15" },
      { quote_ref: "QT-NSS-2026-089 (National Steel)", claim: "INR 6,01,800 landed cost · 4d delivery · Free shipping · Net 45" },
    ],
    generated_by: "deterministic",
    created_by: demoUserId,
  });

  await client
    .from("comparison_sessions")
    .update({ selected_quotation_id: abcQuoteId, decided_by: demoUserId, decided_at: new Date().toISOString() })
    .eq("id", session.id);

  // PO + Partial GRN (90/100) + Flagged Invoice (100/100)
  const { data: poNumberRaw } = await client.rpc("next_document_number", { p_org: orgId, p_prefix: "PO" });
  const poNumber = poNumberRaw as string;
  const { lines: poLines, totals: poTotals } = calculateOrderTotals([{ quantity: 100, unitPrice: 5000, taxPct: 18 }], 10000, 0);
  const { data: poRaw } = await client
    .from("purchase_orders")
    .insert({
      organization_id: orgId,
      po_number: poNumber,
      supplier_id: abc.id,
      quotation_id: abcQuoteId,
      session_id: session.id,
      status: "draft",
      order_date: "2026-11-20",
      expected_delivery_date: "2026-11-25",
      payment_terms: "Net 30",
      currency: "INR",
      category: "Steel",
      project: "Tower B",
      subtotal: poTotals.subtotal,
      tax_total: poTotals.taxTotal,
      delivery_charges: poTotals.deliveryCharges,
      total_amount: poTotals.totalAmount,
      is_demo: true,
      created_by: demoUserId,
    })
    .select("*")
    .single();
  const po = poRaw as PurchaseOrder;

  const { data: poiRaw } = await client
    .from("purchase_order_items")
    .insert({
      organization_id: orgId,
      purchase_order_id: po.id,
      line_no: 1,
      product_name: "TMT Steel Rod 12mm",
      quantity: 100,
      unit: "units",
      unit_price: 5000,
      discount_pct: 0,
      tax_pct: 18,
      line_subtotal: poLines[0].subtotal,
      tax_amount: poLines[0].taxAmount,
      line_total: poLines[0].lineTotal,
    })
    .select("*")
    .single();
  const poi = poiRaw as PurchaseOrderItem;

  for (const s of ["pending_approval", "approved", "ordered"] as const) {
    await client.rpc("transition_purchase_order", { p_po: po.id, p_to: s });
  }

  await client.rpc("record_goods_receipt", {
    p_po: po.id,
    p_receipt_date: "2026-11-26",
    p_items: [
      {
        purchase_order_item_id: poi.id,
        quantity_received: 90,
        quantity_damaged: 0,
        quantity_rejected: 0,
        notes: "10 units short-delivered",
      },
    ],
    p_notes: "Partial delivery at Tower B gate",
    p_delivery_note_ref: "DN-ABC-774",
    p_is_demo: true,
  });

  const { data: poiUpdated } = await client.from("purchase_order_items").select("*").eq("id", poi.id).single();

  const { data: invRaw } = await client
    .from("invoices")
    .insert({
      organization_id: orgId,
      invoice_number: "INV-ABC-2026-881",
      supplier_id: abc.id,
      purchase_order_id: po.id,
      invoice_date: "2026-11-27",
      due_date: "2026-12-27",
      currency: "INR",
      subtotal: 500000,
      tax_total: 90000,
      delivery_charges: 10000,
      total_amount: 600000,
      status: "received",
      extraction_method: "manual",
      is_demo: true,
      created_by: demoUserId,
    })
    .select("*")
    .single();
  const inv = invRaw as Invoice;

  const { data: invItemRaw } = await client
    .from("invoice_items")
    .insert({
      organization_id: orgId,
      invoice_id: inv.id,
      purchase_order_item_id: poi.id,
      line_no: 1,
      product_name: "TMT Steel Rod 12mm",
      quantity: 100,
      unit: "units",
      unit_price: 5000,
      tax_pct: 18,
      line_total: 590000,
    })
    .select("*")
    .single();
  const invItem = invItemRaw as InvoiceItem;

  const match = runThreeWayMatch({
    invoice: inv,
    invoiceItems: [invItem],
    po,
    poItems: [poiUpdated as PurchaseOrderItem],
    hasGrn: true,
    duplicateInvoiceIds: [],
  });

  if (match.discrepancies.length > 0) {
    await client.from("invoice_discrepancies").insert(
      match.discrepancies.map((d) => ({
        organization_id: orgId,
        invoice_id: inv.id,
        invoice_item_id: d.invoice_item_id ?? null,
        purchase_order_item_id: d.purchase_order_item_id ?? null,
        type: d.type,
        severity: d.severity,
        field: d.field,
        expected_value: d.expected_value,
        actual_value: d.actual_value,
        disputed_amount: d.disputed_amount,
        description: d.description,
      })),
    );
    await client
      .from("invoices")
      .update({
        match_status: "discrepancy",
        status: "discrepancy",
        disputed_amount: match.disputedAmount,
        matched_at: new Date().toISOString(),
      })
      .eq("id", inv.id);
  }

  await client.from("procurement_transactions").insert([
    {
      organization_id: orgId,
      supplier_id: abc.id,
      product_name: "TMT Steel Rod 12mm",
      category: "Steel",
      project: "Tower A",
      quantity: 80,
      unit: "units",
      unit_price: 4600,
      net_amount: 368000,
      tax_amount: 66240,
      total_amount: 434240,
      transaction_date: "2026-08-14",
      source: "historical",
      is_demo: true,
    },
    {
      organization_id: orgId,
      supplier_id: prime.id,
      product_name: "Cement 50kg",
      category: "Cement",
      project: "Tower A",
      quantity: 500,
      unit: "bags",
      unit_price: 380,
      net_amount: 190000,
      tax_amount: 34200,
      total_amount: 224200,
      transaction_date: "2026-09-10",
      source: "historical",
      is_demo: true,
    },
    {
      organization_id: orgId,
      supplier_id: national.id,
      product_name: "Construction Sand",
      category: "Aggregates",
      project: "Tower B",
      quantity: 120,
      unit: "tons",
      unit_price: 1450,
      net_amount: 174000,
      tax_amount: 31320,
      total_amount: 205320,
      transaction_date: "2026-10-05",
      source: "historical",
      is_demo: true,
    },
    {
      organization_id: orgId,
      supplier_id: prime.id,
      product_name: "Cement 50kg",
      category: "Cement",
      project: "Tower B",
      quantity: 600,
      unit: "bags",
      unit_price: 415,
      net_amount: 249000,
      tax_amount: 44820,
      total_amount: 293820,
      transaction_date: "2026-11-04",
      source: "historical",
      is_demo: true,
    },
  ]);

  await client.from("budgets").insert([
    {
      organization_id: orgId,
      name: "Q4 Steel Category Budget",
      budget_type: "category",
      category: "Steel",
      period_start: "2026-10-01",
      period_end: "2026-12-31",
      amount: 700000,
      alert_threshold_pct: 80,
      is_demo: true,
      created_by: demoUserId,
    },
    {
      organization_id: orgId,
      name: "Tower B Project Budget",
      budget_type: "project",
      project: "Tower B",
      period_start: "2026-10-01",
      period_end: "2026-12-31",
      amount: 1200000,
      alert_threshold_pct: 80,
      is_demo: true,
      created_by: demoUserId,
    },
  ]);

  await client.from("notifications").insert({
    organization_id: orgId,
    type: "invoice_discrepancy",
    severity: "warning",
    title: "Invoice INV-ABC-2026-881 flagged for review",
    body: "Three-way match detected 10 unreceived units (PO 100 vs GRN 90 vs Invoice 100). Disputed: INR 59,000.",
    link: `/purchase/invoices/${inv.id}`,
  });
}
