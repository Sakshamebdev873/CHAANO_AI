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
  const todayStart = istDayStart(new Date());
  const ackSelect = { repId: true, createdAt: true, ackedAt: true } as const;
  const [reps, counts, acked, ackedToday] = await Promise.all([
    prisma.rep.findMany({ orderBy: [{ isBackup: "asc" }, { name: "asc" }] }),
    prisma.escalation.groupBy({ by: ["repId", "status"], _count: { _all: true } }),
    prisma.escalation.findMany({ where: { status: "ACKED", ackedAt: { not: null } }, select: ackSelect, orderBy: { ackedAt: "desc" }, take: 2000 }),
    // Today's calls on their own, so they are never cut by the all-time sample's cap.
    prisma.escalation.findMany({ where: { status: "ACKED", ackedAt: { gte: todayStart } }, select: ackSelect }),
  ]);
  const count = (repId: string, status: string) => counts.find((c) => c.repId === repId && c.status === status)?._count._all ?? 0;
  const median = (xs: number[]) => (xs.length ? Math.round(xs[Math.floor(xs.length / 2)] as number) : null);

  res.json({
    reps: reps.map((r) => {
      const ackMinutes = (rows: typeof acked) =>
        rows
          .filter((e) => e.repId === r.id)
          .map((e) => ((e.ackedAt as Date).getTime() - e.createdAt.getTime()) / 60_000)
          .sort((a, b) => a - b);
      const minutes = ackMinutes(acked);
      const today = ackMinutes(ackedToday);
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
