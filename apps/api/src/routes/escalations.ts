import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { env } from "../env.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";
import { ackEscalation, verifyAckToken } from "../services/escalationService.js";
import { sendBuyerTemplate } from "../services/followUpService.js";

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
        include: { rep: { select: { name: true } }, lead: { select: { firstName: true, phone: true, whyHot: true, visitSlotText: true } } },
      })
    : null;
  if (!esc) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ status: esc.status, dueAt: esc.dueAt, ackedAt: esc.ackedAt, rep: esc.rep.name, lead: esc.lead });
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
  if (!lead.consentAt || lead.stage === "OPTOUT" || lead.stage === "JUNK") {
    res.status(409).json({ error: "not_callable", message: "Only consenting, non-junk leads get a call." });
    return;
  }
  if (!env.KIPPS_VOICEBOT_ID || !kipps.isConfigured()) {
    res.status(503).json({ error: "voice_not_configured", message: "Set KIPPS_VOICEBOT_ID (and a Kipps calling number) first." });
    return;
  }
  // precall_notice first ("AI assistant 1 minute mein call karegi"). Its failure never blocks the call.
  const precall = await sendBuyerTemplate(lead, "precall_notice");
  try {
    const call = await kipps.phoneCall(lead.phone);
    await prisma.event.create({ data: { leadId: lead.id, type: "call.started", payload: { via: "demo/no-reply", response: (call ?? null) as never } } });
    res.json({ ok: true, precall: precall.outcome });
  } catch (err) {
    const detail = err instanceof KippsError ? { message: err.message, status: err.status ?? null } : { message: String(err) };
    await prisma.event.create({ data: { leadId: lead.id, type: "call.failed", payload: detail } });
    res.status(502).json({ error: "kipps_call_failed", ...detail });
  }
});
