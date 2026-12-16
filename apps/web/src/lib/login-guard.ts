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

/**
 * The client's address as our own proxy saw it. The left of X-Forwarded-For is whatever the client typed;
 * each proxy appends the address it saw on the right. So with N proxies of ours in front of Next.js
 * (TRUSTED_PROXY_HOPS, default 1) the client is the Nth entry from the right, and nothing the client sends
 * can change it. 0 = no proxy: the header can't be trusted at all, so there is no IP (null).
 */
export function clientIpFrom(forwardedFor: string | null | undefined, hops = trustedHops()): string | null {
  if (hops <= 0) return null;
  const chain = (forwardedFor ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return chain.length >= hops ? (chain[chain.length - hops] ?? null) : (chain[0] ?? null);
}

function trustedHops(): number {
  const n = Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

/** Lockout keys. An account and the team code have their own counters, so a new IP per try doesn't help. */
export const ipKey = (ip: string) => `ip:${ip}`;
export const accountKey = (email: string) => `email:${email.trim().toLowerCase()}`;
/** Wrong team codes from anyone, anywhere: signups pause for everyone once there are too many. */
export const TEAM_CODE_KEY = "team-code";

/**
 * In-memory lockout: 5 failures per key in 10 minutes (20 for the shared team-code key).
 * Trade-off: someone who knows a user's email can lock that user out for 10 minutes.
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 5;
const MAX_TEAM_CODE_FAILS = 20;
/** Bounds memory: past this many keys, expired ones go, then the oldest. */
const MAX_KEYS = 5000;
const fails = new Map<string, { count: number; first: number }>();

const limitFor = (key: string) => (key === TEAM_CODE_KEY ? MAX_TEAM_CODE_FAILS : MAX_FAILS);

export function isLockedOut(key: string, now = Date.now()): boolean {
  const f = fails.get(key);
  if (!f) return false;
  if (now - f.first > WINDOW_MS) {
    fails.delete(key);
    return false;
  }
  return f.count >= limitFor(key);
}

export function recordFailure(key: string, now = Date.now()): void {
  const f = fails.get(key);
  if (!f || now - f.first > WINDOW_MS) {
    fails.delete(key);
    fails.set(key, { count: 1, first: now });
  } else f.count++;
  if (fails.size > MAX_KEYS) prune(now);
}

export function clearFailures(key: string): void {
  fails.delete(key);
}

/** Number of keys held (for tests). */
export const lockoutSize = () => fails.size;

function prune(now: number): void {
  for (const [k, f] of fails) if (now - f.first > WINDOW_MS) fails.delete(k);
  // Still too many live keys: drop the oldest (a Map keeps insertion order).
  for (const k of fails.keys()) {
    if (fails.size <= MAX_KEYS) break;
    fails.delete(k);
  }
}
