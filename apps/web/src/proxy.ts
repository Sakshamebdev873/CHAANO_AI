import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, sessionSecret, verifySessionToken } from "./lib/session-token";

/** Optimistic gate in front of the logged-in area. Pages and routes re-check (see lib/session.ts). */
export function proxy(request: NextRequest) {
  const user = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
  if (user) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/dashboard/:path*", "/intake/:path*", "/api/admin/:path*"],
};
