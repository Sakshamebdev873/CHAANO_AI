import { normalizePhone, qualificationPayloadSchema } from "@chhaano/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { afterPrevious, chain, track } from "../lib/background.js";
import { prisma } from "../lib/prisma.js";
import { requireHookSecret } from "../middleware/auth.js";
import { ackByPhones, handOffToHuman, handoffReason } from "../services/escalationService.js";
import { findOrCreateLead, saveQualification } from "../services/qualificationService.js";

export const hooksRouter = Router();

// Kipps calls these from its own servers; 120/min leaves room for a 500-lead campaign burst.
hooksRouter.use("/hooks/kipps", rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));
hooksRouter.use("/hooks/kipps", requireHookSecret);

/**
 * Latency probe for the P1-10 test: a Kipps API Function calls this and must get
 * an answer within 5 sec. No DB work on purpose.
 */
hooksRouter.post("/hooks/kipps/ping", (req, res) => {
  res.json({ ok: true, receivedAt: new Date().toISOString(), echo: req.body ?? null });
});

/**
 * The WhatsApp agent's `save_qualification` API Function (#6). Kipps waits ~5 sec for an answer,
 * and the agent reads the reply, so it gets back the tier and a short line it can act on.
 */
hooksRouter.post("/hooks/kipps/qualification", async (req, res) => {
  const parsed = qualificationPayloadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await prisma.event.create({ data: { type: "qual.rejected", payload: { body: req.body ?? null, issue: parsed.error.issues[0]?.message ?? "invalid" } } });
    res.status(400).json({ ok: false, error: "validation", message: parsed.error.issues[0]?.message });
    return;
  }
  const saved = await saveQualification(parsed.data, req.body);
  if ("error" in saved) {
    res.status(422).json({ ok: false, error: saved.error });
    return;
  }
  track(saved.persisted, "save_qualification");
  const { result } = saved;
  res.json({
    ok: true,
    tier: result.tier,
    score: result.score,
    stage: result.stage,
    // What the agent should tell the buyer next. Hot: a human calls within minutes.
    next:
      result.tier === "HOT"
        ? "hot: tell the buyer our property expert will call within 15 minutes"
        : result.tier === "JUNK"
          ? "junk: thank them politely and close the chat"
          : "continue: answer questions, offer brochure and a visit slot",
  });
});

const handoffSchema = z.object({
  phone: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  reason: z.string().trim().max(200).optional(),
  note: z.string().trim().max(300).optional(),
});

/**
 * The agent's `handoff` API Function: called right before Kipps' "Assign to Human Agent" when the buyer
 * asks for a person, is upset, or wants to negotiate. Answers at once; the rep card goes out after.
 */
hooksRouter.post("/hooks/kipps/handoff", async (req, res) => {
  const parsed = handoffSchema.safeParse(req.body ?? {});
  const phone = parsed.success ? normalizePhone(parsed.data.phone) : undefined;
  if (!parsed.success || !phone?.ok) {
    res.status(422).json({ ok: false, error: "invalid_phone" });
    return;
  }
  const reason = handoffReason(parsed.data.reason);
  const note = parsed.data.note || (parsed.data.reason && parsed.data.reason !== reason ? parsed.data.reason : undefined);
  const e164 = phone.e164;
  await afterPrevious(e164);
  const work = (async () => {
    const { lead } = await findOrCreateLead(e164, {}, "handoff");
    await handOffToHuman(lead.id, reason, note);
  })();
  chain(e164, work);
  track(work, "handoff");
  res.json({ ok: true, reason, next: "tell the buyer a property expert will reply in this chat soon, then stop replying" });
});

const repAckSchema = z.object({
  rep_phone: z.union([z.string(), z.number()]).transform(String),
  lead_phone: z.union([z.string(), z.number()]).transform(String).optional(),
});

/**
 * The rep tapped "Call kar liya ✅" on the hot card. The reply reaches the Kipps WhatsApp agent,
 * whose `rep_ack` API Function posts the rep's number (and the lead's, when the button carries it).
 */
hooksRouter.post("/hooks/kipps/rep-ack", async (req, res) => {
  const body = repAckSchema.parse(req.body ?? {});
  const rep = normalizePhone(body.rep_phone);
  const lead = body.lead_phone ? normalizePhone(body.lead_phone) : undefined;
  if (!rep.ok) {
    res.status(422).json({ ok: false, error: "invalid_phone" });
    return;
  }
  const result = await ackByPhones(rep.e164, lead?.ok ? lead.e164 : undefined);
  if (!result.ok) {
    res.status(404).json({ ok: false, error: "no_open_escalation" });
    return;
  }
  res.json(result);
});
