import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless session token: base64url(payload) + "." + base64url(HMAC-SHA256).
 * Pure functions with no Next.js imports, so proxy.ts, server code and tests can share them.
 * There is one admin (the broker) and no user table, so the payload is only an expiry.
 */
export const SESSION_COOKIE = "chhaano_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // one working day

interface Payload {
  /** Expiry, seconds since epoch. */
  exp: number;
}

function mac(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

export function signSession(secret: string, nowMs = Date.now()): string {
  const payload: Payload = { exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(body, secret).toString("base64url")}`;
}

export function verifySessionToken(token: string | undefined, secret: string, nowMs = Date.now()): boolean {
  if (!token) return false;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return false;

  const expected = mac(body, secret);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return false;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<Payload>;
    return typeof payload.exp === "number" && payload.exp * 1000 > nowMs;
  } catch {
    return false;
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
