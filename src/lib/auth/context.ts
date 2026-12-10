import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, type SupabaseServerClient } from "@/lib/supabase/server";
import type { AppRole, Organization, Profile } from "@/lib/types";

export const ORG_COOKIE = "procuvia_org";

export interface OrgContext {
  supabase: SupabaseServerClient;
  user: { id: string; email: string | null };
  profile: Profile | null;
  org: Organization;
  role: AppRole;
  memberships: { organization: Organization; role: AppRole }[];
  canWrite: boolean;
  isAdmin: boolean;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}

/** Resolve the signed-in user (or null). Cached per request. */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
});

/**
 * Resolve the active organization from the cookie, verified against the
 * user's memberships server-side. Cached per request.
 */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const u = await getUser();
  if (!u) return null;
  const { supabase, user } = u;

  const [{ data: memberRows, error: memberErr }, { data: existingProfile }] = await Promise.all([
    supabase.from("organization_members").select("organization_id, role").eq("user_id", user.id),
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
  ]);

  // Self-heal profile if user signed up before the auth.users trigger existed
  let profile = (existingProfile as Profile | null) ?? null;
  const metaName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  const fallbackName = metaName || (user.email ? user.email.split("@")[0] : "User");
  if (!profile || (!profile.full_name && fallbackName) || (!profile.email && user.email)) {
    const { data: synced } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          email: profile?.email || user.email || null,
          full_name: profile?.full_name || fallbackName,
        },
        { onConflict: "id" },
      )
      .select("*")
      .maybeSingle();
    if (synced) profile = synced as Profile;
  }

  if (memberErr) {
    console.error("[getOrgContext] organization_members query failed:", memberErr.message);
    return null;
  }

  const rawMembers = (memberRows ?? []) as { organization_id: string; role: AppRole }[];
  if (rawMembers.length === 0) return null;

  const orgIds = rawMembers.map((m) => m.organization_id);
  const { data: orgRows, error: orgErr } = await supabase.from("organizations").select("*").in("id", orgIds);
  if (orgErr) {
    console.error("[getOrgContext] organizations query failed:", orgErr.message);
    return null;
  }

  const orgMap = new Map(((orgRows ?? []) as Organization[]).map((o) => [o.id, o]));
  const memberships = rawMembers
    .map((m) => {
      const organization = orgMap.get(m.organization_id);
      return organization ? { organization, role: m.role } : null;
    })
    .filter((m): m is { organization: Organization; role: AppRole } => m !== null)
    .sort((a, b) => a.organization.name.localeCompare(b.organization.name));

  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const preferred = cookieStore.get(ORG_COOKIE)?.value;
  const active = memberships.find((m) => m.organization.id === preferred) ?? memberships[0];

  return {
    supabase,
    user: { id: user.id, email: user.email ?? null },
    profile: (profile as Profile) ?? null,
    org: active.organization,
    role: active.role,
    memberships,
    canWrite: active.role === "admin" || active.role === "procurement_manager",
    isAdmin: active.role === "admin",
  };
});

/** For pages: redirect to login/onboarding when no session/org. */
export async function requireOrgPage(): Promise<OrgContext> {
  const u = await getUser();
  if (!u) redirect("/login");
  const ctx = await getOrgContext();
  if (!ctx) redirect("/onboarding");
  return ctx;
}

/**
 * For server actions / route handlers: throws AuthError when unauthorized.
 * `minRole: "write"` requires admin or procurement_manager; "admin" requires admin.
 * RLS enforces the same rules in the database — this is defence in depth.
 */
export async function requireOrg(minRole: "read" | "write" | "admin" = "read"): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) throw new AuthError("Not signed in or no organization", 401);
  if (minRole === "write" && !ctx.canWrite) throw new AuthError("Your role does not permit this action (requires Procurement Manager or Admin)");
  if (minRole === "admin" && !ctx.isAdmin) throw new AuthError("Only organization admins can perform this action");
  return ctx;
}

export type ActionResult<T = undefined> = { ok: true; data: T; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Wrap a server action body: converts thrown errors into a typed result. */
export async function safeAction<T>(fn: () => Promise<T>, successMessage?: string): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message: successMessage };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    const message = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Unexpected error";
    if (!(e instanceof AuthError) && !(e instanceof ValidationError)) console.error("[action]", e);
    if (e instanceof ValidationError) return { ok: false, error: message, fieldErrors: e.fieldErrors };
    return { ok: false, error: message };
  }
}

export class ValidationError extends Error {
  fieldErrors?: Record<string, string>;
  constructor(message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

/** Parse with zod and throw a ValidationError with field messages. */
export function parseOrThrow<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const k = issue.path.map(String).join(".") || "_";
    if (!fieldErrors[k]) fieldErrors[k] = issue.message;
  }
  const first = Object.entries(fieldErrors)[0];
  throw new ValidationError(first ? `${first[0] === "_" ? "" : `${first[0]}: `}${first[1]}` : "Invalid input", fieldErrors);
}

/** Throw a readable error from a Supabase response. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function unwrap<T = any>(res: { data: T; error: { message: string; code?: string } | null }, what = "Database operation"): any {
  if (res.error) {
    if (res.error.code === "42501") throw new AuthError("Permission denied by organization access policy");
    throw new Error(`${what} failed: ${res.error.message}`);
  }
  return res.data;
}
