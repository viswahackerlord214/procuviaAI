import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env, isSupabaseConfigured } from "@/lib/env";
import { createLocalSupabaseClient } from "./local-pg";

/**
 * Supabase client bound to the current user's session.
 * - When NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY are configured,
 *   connects to Supabase Cloud via @supabase/ssr.
 * - Otherwise, transparently runs against persistent Embedded PostgreSQL (PGlite)
 *   executing the exact same SQL migrations, RPCs, and Row Level Security policies.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createClient(): Promise<SupabaseClient<any>> {
  const cookieStore = await cookies();

  if (!isSupabaseConfigured()) {
    return createLocalSupabaseClient({
      get: (name) => cookieStore.get(name)?.value,
      set: (name, value, maxAge = 60 * 60 * 24 * 30) => {
        try {
          cookieStore.set(name, value, { path: "/", httpOnly: true, sameSite: "lax", maxAge });
        } catch {
          // Ignore cookie writes during RSC render
        }
      },
      delete: (name) => {
        try {
          cookieStore.delete(name);
        } catch {
          // Ignore cookie deletes during RSC render
        }
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as unknown as SupabaseClient<any>;
  }

  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component — middleware refreshes the session instead.
        }
      },
    },
  });
}

export type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
