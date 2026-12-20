import { type BuyerTap, normalizePhone } from "@chhaano/shared";
import type { Lead } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { recordConsent } from "./consentService.js";
import { sendArrivedNotice } from "./escalationService.js";
import { refreshKippsContact } from "./kippsSync.js";
import { callOnRequest, openFeedbackCard, optOut, pauseVisit, planFeedbackCard } from "./followUpService.js";

const FEEDBACK: Partial<Record<BuyerTap, "good" | "ok" | "bad">> = { feedback_good: "good", feedback_ok: "ok", feedback_bad: "bad" };

/** An arrival counts only for a booked visit, from this long before the slot ("aa gaya" two days early is something else). */
const EARLY_ARRIVAL_MS = 6 * 60 * 60 * 1000;

/** What each buyer tap does. Every tap is already on the timeline as `buyer.tap` before this runs. */
export async function handleTap(lead: Lead, tap: BuyerTap, at: Date): Promise<void> {
  const iso = at.toISOString();
  switch (tap) {
    case "call_me": {
      // The buyer asked: the AI calls now (or at 9 am if it is night). Consent is logged first.
      const outcome = await callOnRequest(lead, "buyer_tap", new Date(Math.max(at.getTime(), Date.now())));
      logger.info({ leadId: lead.id, outcome }, "buyer asked for a call");
      return;
    }
    case "no_call":
      await prisma.event.create({ data: { leadId: lead.id, type: "call.declined", payload: { at: iso } } });
      return;
    case "coming":
      await prisma.event.create({ data: { leadId: lead.id, type: "visit.confirmed", payload: { at: iso, slot: lead.visitSlotText } } });
      return;
    case "arrived": {
      const early = lead.visitSlot && !env.FOLLOWUP_DEMO_MINUTES && lead.visitSlot.getTime() - at.getTime() > EARLY_ARRIVAL_MS;
      if (!lead.visitSlotText || early) {
        await prisma.event.create({ data: { leadId: lead.id, type: "tap.logged", payload: { tap, at: iso, reason: early ? "visit_is_later" : "no_visit" } } });
        return;
      }
      // Proof of attendance (no QR): the first tap counts, the rep is told at once.
      const marked = await prisma.lead.updateMany({ where: { id: lead.id, visitAttendedAt: null }, data: { visitAttendedAt: at } });
      if (marked.count === 0) return;
      await prisma.event.create({ data: { leadId: lead.id, type: "visit.attended", payload: { at: iso, slot: lead.visitSlotText } } });
      await sendArrivedNotice({ ...lead, visitAttendedAt: at });
      return;
    }
    case "reschedule":
      // Riya asks for a new slot in the chat; her save with the new visit_slot re-plans the visit sequence.
      await prisma.event.create({ data: { leadId: lead.id, type: "visit.reschedule_requested", payload: { at: iso, slot: lead.visitSlotText } } });
      await pauseVisit(lead.id, at);
      return;
    case "feedback_good":
    case "feedback_ok":
    case "feedback_bad": {
      const feedback = FEEDBACK[tap]!;
      const updated = await prisma.lead.update({ where: { id: lead.id }, data: { visitFeedback: feedback } });
      await prisma.event.create({ data: { leadId: lead.id, type: "visit.feedback", payload: { feedback, at: iso } } });
      // Liked it: the rep calls now to book. Otherwise the card waits for Riya's "kya pasand nahi aaya?" answer.
      if (feedback === "good") await openFeedbackCard(updated);
      else await planFeedbackCard(lead.id, new Date(), at);
      return;
    }
    case "optin_yes":
    case "optin_no": {
      const yes = tap === "optin_yes";
      await prisma.lead.update({ where: { id: lead.id }, data: { followUpOptIn: yes } });
      await recordConsent(lead.id, yes ? "updates_optin" : "updates_optout", "buyer_tap", { at: iso });
      return;
    }
    case "stop":
      await optOut(lead.id, at);
      return;
    case "start": {
      // Only after a STOP. The next save scores the lead afresh, so a buyer who came back can reach a rep again.
      const back = await prisma.lead.updateMany({ where: { id: lead.id, stage: "OPTOUT" }, data: { stage: "CONTACTED", tier: null, leadScore: null, whyHot: null, followUpOptIn: null } });
      if (back.count > 0) {
        await recordConsent(lead.id, "optin_again", "whatsapp_start", { at: iso });
        // Kipps still says "Said STOP: do not message or call".
        refreshKippsContact(lead.id, [], "Wrote START again: may be contacted");
      }
      return;
    }
    default:
      await prisma.event.create({ data: { leadId: lead.id, type: "tap.logged", payload: { tap, at: iso } } });
  }
}

/** Riya's function waits ~5 s for our answer, so the START check may take this long at most. */
const RESTART_CHECK_MS = 2_500;

/**
 * "START" comes with Riya's save seconds later, before the worker's next look at the chats. On 20 Dec that save
 * was refused as "said STOP", yet Riya told the buyer the visit was noted and never saved it again.
 * So a save for an opted-out buyer first checks whether they have written START since the STOP.
 */
export async function reopenIfRestarted(
  phone: string,
  restartAt: ((phone: string, stoppedAt?: Date) => Promise<Date | null>) | undefined = env.KIPPS_WHATSAPP_AGENT_ID && kipps.isConfigured() ? kipps.buyerRestartAt : undefined,
): Promise<boolean> {
  const p = normalizePhone(phone);
  if (!p.ok || !restartAt) return false;
  const lead = await prisma.lead.findUnique({ where: { phone: p.e164 } });
  if (!lead || lead.stage !== "OPTOUT" || lead.isSimulated) return false;
  let timer: NodeJS.Timeout | undefined;
  try {
    const stop = await prisma.event.findFirst({ where: { leadId: lead.id, type: "lead.optout" }, orderBy: { createdAt: "desc" }, select: { payload: true } });
    const stopped = new Date(String((stop?.payload as { at?: unknown } | null)?.at ?? ""));
    const at = await Promise.race([restartAt(lead.phone, Number.isNaN(stopped.getTime()) ? undefined : stopped), new Promise<null>((r) => (timer = setTimeout(() => r(null), RESTART_CHECK_MS)))]);
    if (!at) return false;
    await handleTap(lead, "start", at);
    return true;
  } catch (err) {
    logger.warn({ leadId: lead.id, err: err instanceof Error ? err.message : String(err) }, "START check failed");
    return false;
  } finally {
    clearTimeout(timer);
  }
}
