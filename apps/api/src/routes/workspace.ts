import { Router } from "express";
import { z } from "zod";
import { env } from "../env.js";
import { istDayStart } from "../lib/ist.js";
import { kipps } from "../lib/kipps.js";
import { prisma } from "../lib/prisma.js";
import { storage } from "../lib/storage.js";
import { requireServer } from "../middleware/auth.js";
import { getEscalationSetting, setEscalationMinutes } from "../services/workspaceSettings.js";

/** Team and setup screens: the reps with their follow-up record, and which connections are configured. */
export const workspaceRouter = Router();

workspaceRouter.get("/api/reps", requireServer, async (_req, res) => {
  const [reps, counts, acked] = await Promise.all([
    prisma.rep.findMany({ orderBy: [{ isBackup: "asc" }, { name: "asc" }] }),
    prisma.escalation.groupBy({ by: ["repId", "status"], _count: { _all: true } }),
    prisma.escalation.findMany({ where: { status: "ACKED", ackedAt: { not: null } }, select: { repId: true, createdAt: true, ackedAt: true }, take: 2000 }),
  ]);
  const count = (repId: string, status: string) => counts.find((c) => c.repId === repId && c.status === status)?._count._all ?? 0;
  const todayStart = istDayStart(new Date()).getTime();
  const median = (xs: number[]) => (xs.length ? Math.round(xs[Math.floor(xs.length / 2)] as number) : null);

  res.json({
    reps: reps.map((r) => {
      const mine = acked.filter((e) => e.repId === r.id);
      const ackMinutes = (rows: typeof mine) => rows.map((e) => ((e.ackedAt as Date).getTime() - e.createdAt.getTime()) / 60_000).sort((a, b) => a - b);
      const minutes = ackMinutes(mine);
      const today = ackMinutes(mine.filter((e) => (e.ackedAt as Date).getTime() >= todayStart));
      return {
        id: r.id,
        name: r.name,
        phone: r.phone,
        isBackup: r.isBackup,
        pending: count(r.id, "PENDING"),
        acked: count(r.id, "ACKED"),
        missed: count(r.id, "ESCALATED"),
        medianAckMinutes: median(minutes),
        ackedToday: today.length,
        medianAckMinutesToday: median(today),
      };
    }),
  });
});

async function workspaceInfo() {
  const backup = await getEscalationSetting();
  return {
    escalationMinutes: backup.minutes,
    escalationMinutesSource: backup.source,
    connections: {
      kipps: kipps.isConfigured(),
      whatsappAgent: kipps.isConfigured() && Boolean(env.KIPPS_WHATSAPP_AGENT_ID),
      voice: kipps.isConfigured() && Boolean(env.KIPPS_VOICEBOT_ID),
      storage: storage.isConfigured(),
    },
  };
}

workspaceRouter.get("/api/workspace", requireServer, async (_req, res) => {
  res.json(await workspaceInfo());
});

const workspacePatch = z.object({ escalationMinutes: z.number().int().min(1).max(120) });

/** The dashboard's Team page changes the backup window. Open escalations keep their dueAt. */
workspaceRouter.patch("/api/workspace", requireServer, async (req, res) => {
  const body = workspacePatch.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "invalid_body", message: "escalationMinutes must be a whole number from 1 to 120." });
    return;
  }
  await setEscalationMinutes(body.data.escalationMinutes);
  res.json(await workspaceInfo());
});
