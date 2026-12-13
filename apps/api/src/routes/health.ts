import { Router } from "express";
import { prisma } from "../lib/prisma.js";

export const healthRouter = Router();

healthRouter.get("/health", async (_req, res) => {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, db: "up", dbMs: Date.now() - started, uptimeSec: Math.round(process.uptime()) });
  } catch {
    res.status(503).json({ ok: false, db: "down", uptimeSec: Math.round(process.uptime()) });
  }
});
