import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, type SessionUser, sessionSecret, signSession, verifySessionToken } from "./session-token";

export type { SessionUser };

export async function createSession(user: SessionUser): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, signSession(sessionSecret(), user), {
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

export async function getSessionUser(): Promise<SessionUser | null> {
  // The expiry check reads the clock (Date.now()); io() marks this as request-time work, so no page
  // that checks the session fails with "unstable value Date.now() while prerendering".
  await io();
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
}

/**
 * Data Access Layer check. proxy.ts already redirects logged-out visitors, but every
 * server component and route that touches lead data checks again (defence in depth).
 */
export async function requireSession(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}
