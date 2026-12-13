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

/** Guards lead PII and uploads. Open when DASHBOARD_PASSWORD is unset (local dev only). */
export const requireDashboard: RequestHandler = (req, res, next) => {
  if (!env.DASHBOARD_PASSWORD) {
    if (env.NODE_ENV === "production") {
      res.status(503).json({ error: "DASHBOARD_PASSWORD is not configured" });
      return;
    }
    next();
    return;
  }
  const got = req.get("x-dashboard-key") ?? "";
  if (!safeEqual(got, env.DASHBOARD_PASSWORD)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
};
