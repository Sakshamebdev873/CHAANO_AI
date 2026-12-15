import {
  type QualificationPayload,
  type ScoreResult,
  type Tier,
  normalizePhone,
  parseTimeline,
  scoreLead,
  signalsFromQualification,
  whyHot,
} from "@chhaano/shared";
import type { Lead, Prisma, Stage } from "../generated/prisma/client.js";
import { afterPrevious, chain } from "../lib/background.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { openEscalation } from "./escalationService.js";
import { afterQualification, parseVisitSlot } from "./followUpService.js";
import { refreshKippsContact } from "./kippsSync.js";

export interface SaveResult {
  leadId: string;
  created: boolean;
  tier: Tier;
  score: number;
  stage: Stage;
  whyHot: string;
  kippsTier: Tier | null;
}

/** Kipps Lead Qualification labels → our tiers. */
export function kippsTier(status: string | null | undefined): Tier | null {
  switch (status?.trim().toLowerCase()) {
    case "hot":
      return "HOT";
    case "warm":
      return "WARM";
    case "cold":
      return "COLD";
    case "unknown":
      return "UNKNOWN";
    default:
      return null;
  }
}

/** Where a tier puts the lead. OPTOUT is final: nothing brings an opted-out lead back. */
function nextStage(lead: Lead, result: ScoreResult, hasVisit: boolean, optout: boolean): Stage {
  if (lead.stage === "OPTOUT" || optout) return "OPTOUT";
  switch (result.tier) {
    case "JUNK":
      return "JUNK";
    case "HOT":
      return hasVisit ? "VISIT_BOOKED" : "HOT_HANDED_OFF";
    case "WARM":
      return "WARM";
    case "COLD":
      return "COLD";
    default:
      return "CONTACTED";
  }
}

/** The lead for this phone, or a new one for a buyer who messaged the Kipps number first. */
export async function findOrCreateLead(
  e164: string,
  q: { name?: string | null },
  via = "save_qualification",
): Promise<{ lead: Lead; created: boolean }> {
  const existing = await prisma.lead.findUnique({ where: { phone: e164 } });
  if (existing) return { lead: existing, created: false };
  // A buyer who messaged the Kipps number first (click-to-WhatsApp): they started the chat, so they opted in.
  try {
    const lead = await prisma.lead.create({
      data: {
        phone: e164,
        firstName: q.name ?? null,
        sources: ["whatsapp"],
        consentSource: "whatsapp:inbound",
        consentAt: new Date(),
        stage: "QUALIFYING",
        enquiries: { create: { source: "whatsapp", raw: { via } } },
      },
    });
    await prisma.event.create({ data: { leadId: lead.id, type: "lead.created", payload: { sources: ["whatsapp"], via } } });
    return { lead, created: true };
  } catch {
    // Lost a race with another create for the same phone.
    return { lead: await prisma.lead.findUniqueOrThrow({ where: { phone: e164 } }), created: false };
  }
}

/**
 * The WhatsApp agent's save_qualification. Scores the answers with our rubric and returns the tier at
 * once (Kipps waits at most ~5 sec). Writing it down happens in `persisted`, after the response:
 * both scores as Qualification rows (Kipps' and ours), the lead's new tier and stage, and for HOT an
 * escalation (rep card + ack timer). Saves for one phone run one after another, never interleaved.
 */
export async function saveQualification(
  q: QualificationPayload,
  raw: unknown,
): Promise<{ result: SaveResult; persisted: Promise<void> } | { error: "invalid_phone" }> {
  const phone = normalizePhone(q.phone);
  if (!phone.ok) return { error: "invalid_phone" };

  await afterPrevious(phone.e164);
  const { lead, created } = await findOrCreateLead(phone.e164, q);

  // A slot booked in an earlier save still counts: a later save without it must not drop the visit.
  const visitText = q.visit_slot ?? lead.visitSlotText ?? undefined;
  // Same for the other answers: the agent saves twice per chat, and the second save often carries only
  // what changed ("payment plan bhejo"). Without these a WARM lead fell to COLD and lost its nurture.
  const known = {
    timeline: q.timeline ?? (lead.timelineMonths != null ? `${lead.timelineMonths} months` : undefined),
    loan_status: q.loan_status ?? lead.loanStatus ?? undefined,
    decision_maker: q.decision_maker ?? lead.decisionMaker ?? undefined,
    purpose: q.purpose ?? lead.purpose ?? undefined,
  };
  const signals = signalsFromQualification(
    { ...q, ...known, visit_slot: visitText },
    { source: lead.sources[0], enquiryCount: lead.enquiryCount, budget: lead.budget, bhk: lead.bhk, location: lead.location },
  );
  const result = scoreLead(signals);
  const why = result.tier === "JUNK" ? result.reasons.join("; ") : whyHot(result);
  const optout = signals.disqualifier === "optout";
  const stage = nextStage(lead, result, Boolean(visitText), optout);
  const theirs = kippsTier(q.lead_status);
  const timeline = parseTimeline(q.timeline);

  const update: Prisma.LeadUpdateInput = {
    tier: stage === "OPTOUT" ? "JUNK" : result.tier,
    leadScore: result.score,
    stage,
    whyHot: why,
    // The chat is fresher than the form: its answers win.
    ...(q.name && !lead.firstName ? { firstName: q.name } : {}),
    ...(q.budget ? { budget: q.budget } : {}),
    ...(q.bhk ? { bhk: q.bhk } : {}),
    ...(q.locality ? { location: q.locality } : {}),
    ...(typeof timeline === "number" ? { timelineMonths: Math.round(timeline) } : {}),
    ...(q.loan_status ? { loanStatus: q.loan_status } : {}),
    ...(q.purpose ? { purpose: q.purpose } : {}),
    ...(q.decision_maker ? { decisionMaker: q.decision_maker } : {}),
    ...(visitText ? { visitSlotText: visitText, visitSlot: parseVisitSlot(visitText) } : {}),
    ...(result.tier === "JUNK" ? { junkReason: `agent:${signals.disqualifier}` } : {}),
  };

  const persisted = (async () => {
    const [, , updated] = await prisma.$transaction([
      prisma.qualification.create({
        data: {
          leadId: lead.id,
          source: "KIPPS_AGENT",
          score: q.lead_score ?? null,
          tier: theirs,
          fields: raw as Prisma.InputJsonValue,
          summary: q.summary ?? null,
        },
      }),
      prisma.qualification.create({
        data: {
          leadId: lead.id,
          source: "RUBRIC",
          score: result.score,
          tier: result.tier,
          fields: { signals: result.signals, reasons: result.reasons, budgetFit: result.budgetFit } as unknown as Prisma.InputJsonValue,
          summary: why,
        },
      }),
      prisma.lead.update({ where: { id: lead.id }, data: update }),
      prisma.event.create({
        data: {
          leadId: lead.id,
          type: "qual.saved",
          payload: { tier: result.tier, score: result.score, stage, kippsTier: theirs, kippsScore: q.lead_score ?? null, reasons: result.reasons },
        },
      }),
    ]);
    if (result.tier === "HOT" && stage !== "OPTOUT") await openEscalation(lead.id);
    await afterQualification(lead, updated).catch((err) => logger.error({ err, leadId: lead.id }, "follow-up planning failed"));
    refreshKippsContact(lead.id);
  })();
  chain(phone.e164, persisted);

  return { result: { leadId: lead.id, created, tier: result.tier, score: result.score, stage, whyHot: why, kippsTier: theirs }, persisted };
}
