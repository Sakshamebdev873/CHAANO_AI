import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "../env.js";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Kipps API Functions send X-Chhaano-Secret on every call. */
export const requireHookSecret: RequestHandler = (req, res, next) => {
  if (!env.HOOK_SECRET) {
    res.status(503).json({ error: "HOOK_SECRET is not configured" });
    return;
  }
  const got = req.get("x-chhaano-secret") ?? "";
  if (!safeEqual(got, env.HOOK_SECRET)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
};

/** Local dev without SERVER_SECRET, switched on by hand. Never in production. */
export const insecureLocal = () => env.ALLOW_INSECURE_LOCAL && env.NODE_ENV !== "production";

/**
 * Guards lead PII and uploads. Only the Next.js server calls these routes, after it has
 * checked the user's login cookie; it proves itself with X-Server-Secret.
 * Fails closed: with SERVER_SECRET unset every call gets 503, unless ALLOW_INSECURE_LOCAL=1 outside production.
 */
export const requireServer: RequestHandler = (req, res, next) => {
  if (!env.SERVER_SECRET) {
    if (insecureLocal()) {
      next();
      return;
    }
    res.status(503).json({ error: "SERVER_SECRET is not configured" });
    return;
  }
  const got = req.get("x-server-secret") ?? "";
  if (!safeEqual(got, env.SERVER_SECRET)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
};
