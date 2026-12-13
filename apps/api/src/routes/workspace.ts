import { Router } from "express";
import { env } from "../env.js";
import { kipps } from "../lib/kipps.js";
import { prisma } from "../lib/prisma.js";
import { storage } from "../lib/storage.js";
import { requireServer } from "../middleware/auth.js";

/** Team and setup screens: the reps with their follow-up record, and which connections are configured. */
export const workspaceRouter = Router();

workspaceRouter.get("/api/reps", requireServer, async (_req, res) => {
  const [reps, counts, acked] = await Promise.all([
    prisma.rep.findMany({ orderBy: [{ isBackup: "asc" }, { name: "asc" }] }),
    prisma.escalation.groupBy({ by: ["repId", "status"], _count: { _all: true } }),
    prisma.escalation.findMany({ where: { status: "ACKED", ackedAt: { not: null } }, select: { repId: true, createdAt: true, ackedAt: true }, take: 2000 }),
  ]);
  const count = (repId: string, status: string) => counts.find((c) => c.repId === repId && c.status === status)?._count._all ?? 0;

  res.json({
    reps: reps.map((r) => {
      const minutes = acked
        .filter((e) => e.repId === r.id)
        .map((e) => ((e.ackedAt as Date).getTime() - e.createdAt.getTime()) / 60_000)
        .sort((a, b) => a - b);
      return {
        id: r.id,
        name: r.name,
        phone: r.phone,
        isBackup: r.isBackup,
        pending: count(r.id, "PENDING"),
        acked: count(r.id, "ACKED"),
        missed: count(r.id, "ESCALATED"),
        medianAckMinutes: minutes.length ? Math.round(minutes[Math.floor(minutes.length / 2)] as number) : null,
      };
    }),
  });
});

workspaceRouter.get("/api/workspace", requireServer, (_req, res) => {
  res.json({
    escalationMinutes: env.ESCALATION_MINUTES,
    connections: {
      kipps: kipps.isConfigured(),
      whatsappAgent: kipps.isConfigured() && Boolean(env.KIPPS_WHATSAPP_AGENT_ID),
      voice: kipps.isConfigured() && Boolean(env.KIPPS_VOICEBOT_ID),
      storage: storage.isConfigured(),
    },
  });
});
