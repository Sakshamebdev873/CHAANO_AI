import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, sessionSecret, signSession, verifySessionToken } from "./session-token";

export async function createSession(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, signSession(sessionSecret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function deleteSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function isLoggedIn(): Promise<boolean> {
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
}

/**
 * Data Access Layer check. proxy.ts already redirects logged-out visitors, but every
 * server component and route that touches lead data checks again (defence in depth).
 */
export async function requireSession(): Promise<void> {
  if (!(await isLoggedIn())) redirect("/login");
}
