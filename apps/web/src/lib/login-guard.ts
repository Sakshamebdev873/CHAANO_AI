import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/**
 * Signups need the team code (SIGNUP_CODE): every account sees the team's leads,
 * so strangers must not be able to make one. "closed" when no code is configured.
 */
export function checkSignupCode(input: string): "ok" | "wrong" | "closed" {
  const expected = process.env.SIGNUP_CODE;
  if (!expected) return "closed";
  return timingSafeEqual(sha256(input.trim()), sha256(expected)) ? "ok" : "wrong";
}

/** Same-site path only, so ?next= can't bounce a logged-in user to another site. */
export function safeNextPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return fallback;
  }
  return value;
}

/** In-memory lockout: 5 failed logins or signups per IP in 10 minutes. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 5;
const fails = new Map<string, { count: number; first: number }>();

export function isLockedOut(ip: string, now = Date.now()): boolean {
  const f = fails.get(ip);
  if (!f) return false;
  if (now - f.first > WINDOW_MS) {
    fails.delete(ip);
    return false;
  }
  return f.count >= MAX_FAILS;
}

export function recordFailure(ip: string, now = Date.now()): void {
  const f = fails.get(ip);
  if (!f || now - f.first > WINDOW_MS) fails.set(ip, { count: 1, first: now });
  else f.count++;
}

export function clearFailures(ip: string): void {
  fails.delete(ip);
}
