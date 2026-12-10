import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decodeLocalSession, LOCAL_SESSION_COOKIE } from "./local-session";

const PUBLIC_PATHS = ["/", "/login", "/signup", "/forgot-password", "/auth", "/setup"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => (p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`)));
}

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const { pathname } = request.nextUrl;

  // Embedded Local PostgreSQL mode when Supabase Cloud env vars are not set:
  // Never trap the user on /setup — enforce auth via the local session cookie.
  if (!url || !key) {
    const localUser = decodeLocalSession(request.cookies.get(LOCAL_SESSION_COOKIE)?.value);
    if (!localUser && !isPublic(pathname) && !pathname.startsWith("/api/")) {
      const u = request.nextUrl.clone();
      u.pathname = "/login";
      u.searchParams.set("next", pathname);
      return NextResponse.redirect(u);
    }
    if (localUser && (pathname === "/login" || pathname === "/signup")) {
      const u = request.nextUrl.clone();
      u.pathname = "/dashboard";
      u.search = "";
      return NextResponse.redirect(u);
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;

  if (!user && !isPublic(pathname) && !pathname.startsWith("/api/")) {
    const u = request.nextUrl.clone();
    u.pathname = "/login";
    u.searchParams.set("next", pathname);
    return NextResponse.redirect(u);
  }
  if (user && (pathname === "/login" || pathname === "/signup")) {
    const u = request.nextUrl.clone();
    u.pathname = "/dashboard";
    u.search = "";
    return NextResponse.redirect(u);
  }
  return response;
}
