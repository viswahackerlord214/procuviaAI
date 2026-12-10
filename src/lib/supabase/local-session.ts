/**
 * Edge-safe session token encoding/decoding for Local Embedded PostgreSQL mode
 * (used when NEXT_PUBLIC_SUPABASE_URL is not configured).
 */
export const LOCAL_SESSION_COOKIE = "procuvia_local_session";

export interface LocalSessionUser {
  id: string;
  email: string;
}

export function encodeLocalSession(user: LocalSessionUser): string {
  const payload = JSON.stringify({ id: user.id, email: user.email });
  return Buffer.from(payload, "utf8").toString("base64url");
}

export function decodeLocalSession(raw: string | undefined | null): LocalSessionUser | null {
  if (!raw) return null;
  try {
    const json =
      typeof Buffer !== "undefined"
        ? Buffer.from(raw, "base64url").toString("utf8")
        : atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
    const parsed = JSON.parse(json) as { id?: unknown; email?: unknown };
    if (typeof parsed.id === "string" && parsed.id.length > 10 && typeof parsed.email === "string") {
      return { id: parsed.id, email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}
