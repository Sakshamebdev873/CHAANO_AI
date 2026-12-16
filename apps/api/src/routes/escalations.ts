import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";
import { ackEscalation, verifyAckToken } from "../services/escalationService.js";
import { startNoReplyCall } from "../services/followUpService.js";

export const escalationsRouter = Router();

const ackLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

/** Web fallback for the rep's ack: the signed link on the card opens /ack/<token> in Next.js, which posts here. */
escalationsRouter.post("/api/ack", ackLimiter, requireServer, async (req, res) => {
  const { token } = z.object({ token: z.string().min(10).max(200) }).parse(req.body ?? {});
  const id = verifyAckToken(token);
  if (!id) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const result = await ackEscalation(id, "web");
  if (!result.ok) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const lead = await prisma.lead.findUnique({ where: { id: result.leadId }, select: { firstName: true } });
  res.json({ ...result, leadName: lead?.firstName ?? null });
});

/** What the ack page shows before the rep taps: who the buyer is and whether it is still open. */
escalationsRouter.get("/api/ack/:token", ackLimiter, requireServer, async (req, res) => {
  const id = verifyAckToken(String(req.params.token));
  const esc = id
    ? await prisma.escalation.findUnique({
        where: { id },
        include: { rep: { select: { name: true } }, lead: { select: { firstName: true, phone: true, whyHot: true, visitSlotText: true, bhk: true, location: true, budget: true, timelineMonths: true } } },
      })
    : null;
  if (!esc) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ status: esc.status, createdAt: esc.createdAt, dueAt: esc.dueAt, ackedAt: esc.ackedAt, rep: esc.rep.name, lead: esc.lead });
});

/** The dashboard's "Mark as called": same close as the rep's own ack, by escalation id. */
escalationsRouter.post("/api/escalations/:id/ack", requireServer, async (req, res) => {
  const result = await ackEscalation(String(req.params.id), "web");
  if (!result.ok) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json(result);
});

/** Open escalations for the dashboard: who is waiting on which rep, and for how long. */
escalationsRouter.get("/api/escalations", requireServer, async (_req, res) => {
  const rows = await prisma.escalation.findMany({
    where: { status: { in: ["PENDING", "ESCALATED"] } },
    orderBy: { dueAt: "asc" },
    take: 50,
    include: {
      rep: { select: { name: true, isBackup: true } },
      lead: { select: { id: true, firstName: true, phone: true, leadScore: true, whyHot: true } },
    },
  });
  res.json({ escalations: rows });
});

/**
 * Demo: "this lead never replied", so call them now (#12 backup path). Needs the Kipps voicebot and a
 * calling number. Consent is checked first, as for every outbound touch.
 */
escalationsRouter.post("/demo/no-reply/:leadId", requireServer, async (req, res) => {
  const lead = await prisma.lead.findUnique({ where: { id: String(req.params.leadId) } });
  if (!lead) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  // Same path as the worker's no-reply timer, run now: the call, then precall_notice if it started.
  const call = await startNoReplyCall(lead, "demo/no-reply");
  if (call.outcome === "not_callable") {
    res.status(409).json({ error: "not_callable", message: "Only consenting, non-junk, real leads get a call." });
  } else if (call.outcome === "not_configured") {
    res.status(503).json({ error: "voice_not_configured", message: "Set KIPPS_VOICEBOT_ID (and a Kipps calling number) first." });
  } else if (call.outcome === "deferred") {
    res.status(409).json({ error: "outside_call_hours", message: "Buyers are only called between 9 am and 9 pm IST.", until: call.until?.toISOString() ?? null });
  } else if (call.outcome === "failed") {
    res.status(502).json({ error: "kipps_call_failed", message: call.error, status: call.status ?? null });
  } else {
    res.json({ ok: true, precall: call.precall });
  }
});
