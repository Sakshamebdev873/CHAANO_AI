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

/**
 * Guards lead PII and uploads. Only the Next.js server calls these routes, after it has
 * checked the user's login cookie; it proves itself with X-Server-Secret.
 * Open when SERVER_SECRET is unset, but only outside production (local dev).
 */
export const requireServer: RequestHandler = (req, res, next) => {
  if (!env.SERVER_SECRET) {
    if (env.NODE_ENV === "production") {
      res.status(503).json({ error: "SERVER_SECRET is not configured" });
      return;
    }
    next();
    return;
  }
  const got = req.get("x-server-secret") ?? "";
  if (!safeEqual(got, env.SERVER_SECRET)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
};
