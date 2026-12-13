import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time check against DASHBOARD_PASSWORD (hashing first makes lengths equal). */
export function checkPassword(input: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected) throw new Error("DASHBOARD_PASSWORD is not set");
  return timingSafeEqual(sha256(input), sha256(expected));
}

/** Same-site path only, so ?next= can't bounce a logged-in user to another site. */
export function safeNextPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return fallback;
  }
  return value;
}

/** In-memory lockout: 5 wrong passwords per IP in 10 minutes. Enough for one broker's dashboard. */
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
