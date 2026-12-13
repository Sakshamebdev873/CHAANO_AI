import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless session token: base64url(payload) + "." + base64url(HMAC-SHA256).
 * Pure functions with no Next.js imports, so proxy.ts, server code and tests can share them.
 */
export const SESSION_COOKIE = "chhaano_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // one working day

export interface SessionUser {
  id: string;
  name: string;
}

interface Payload {
  sub: string;
  name: string;
  /** Expiry, seconds since epoch. */
  exp: number;
}

function mac(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

export function signSession(secret: string, user: SessionUser, nowMs = Date.now()): string {
  const payload: Payload = { sub: user.id, name: user.name, exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(body, secret).toString("base64url")}`;
}

/** The signed-in user, or null for a missing, forged, malformed or expired token. */
export function verifySessionToken(token: string | undefined, secret: string, nowMs = Date.now()): SessionUser | null {
  if (!token) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;

  const expected = mac(body, secret);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;

  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<Payload>;
    if (typeof p.exp !== "number" || p.exp * 1000 <= nowMs) return null;
    if (typeof p.sub !== "string" || typeof p.name !== "string") return null;
    return { id: p.sub, name: p.name };
  } catch {
    return null;
  }
}

/** Fails loudly on a missing or weak secret instead of signing with something guessable. */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters (try: openssl rand -base64 48)");
  }
  return secret;
}
