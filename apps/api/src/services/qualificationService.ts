import {
  DEMO_PROJECT,
  FAMILY_DECISION,
  costSheet,
  costSheetText,
  unitFor,
  type LoanCheck,
  loanCheck,
  loanCheckText,
  noIncome,
  objectionText,
  parseBudgetInr,
  parseEmiInr,
  parseMonthlyInr,
  parseSavingsInr,
  type QualificationPayload,
  type ScoreResult,
  type Tier,
  normalizePhone,
  parseFinancing,
  parseTimeline,
  questionKey,
  scoreLead,
  signalsFromQualification,
  whyHot,
} from "@chhaano/shared";
import type { Lead, Prisma, QualSource, Stage } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { reserve } from "../lib/background.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { recordConsent } from "./consentService.js";
import { openEscalation } from "./escalationService.js";
import { afterQualification, objectionSaved, datedSlot, parseVisitSlot, rescheduleOpen, slotProblem, stoppedOnWhatsApp } from "./followUpService.js";
import { refreshKippsContact } from "./kippsSync.js";

export interface SaveResult {
  leadId: string;
  created: boolean;
  tier: Tier;
  score: number;
  stage: Stage;
  whyHot: string;
  kippsTier: Tier | null;
  /** A site visit is booked (in this save or an earlier one). */
  visitBooked: boolean;
  /** The booked time, when we could read it. */
  visitAt?: Date;
  /** This save booked or moved the visit (not the same slot sent again). */
  newBooking: boolean;
  /** The slot in this save was refused: gone already, or the site is closed then. */
  badSlot?: "past" | "closed";
  /** Where a moved visit was before: the calendar invite for that time has to move too. */
  movedFrom?: Date;
  /** Already HOT before this save: the "expert 15 minute mein call karenge" promise was made then. */
  wasHot: boolean;
  /** Sach Sheet line for Riya (all-in cost with RERA), when the buyer asked the price and the BHK is known. */
  costSheet?: string;
  /** Loan Mitra's line for Riya, when this save carried income, EMIs or savings. */
  loanCheck?: string;
  /** The save carried a question the agent could not answer: noted for the expert, or already noted. */
  openQuestion?: "noted" | "already_noted";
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

/** How far along a lead is. A save never moves a lead down this ladder; only JUNK and OPTOUT leave it. */
const PROGRESS: Partial<Record<Stage, number>> = {
  NEW: 0,
  CONTACTED: 1,
  QUALIFYING: 1,
  COLD: 2,
  WARM: 3,
  HOT_HANDED_OFF: 4,
  VISIT_BOOKED: 5,
};

/**
 * Where a save puts the lead, and whether its tier/score change with it. OPTOUT is final. A later save that
 * scores lower (often a partial one, "payment plan bhejo") never moves a lead backwards: a HOT lead whose
 * rep has the card must not drop to WARM and start getting nurture templates. Only JUNK and OPTOUT do.
 */
export function settleStage(current: Stage, computed: Stage): { stage: Stage; kept: boolean } {
  if (current === "OPTOUT" || computed === "OPTOUT") return { stage: "OPTOUT", kept: false };
  if (computed === "JUNK") return { stage: "JUNK", kept: false };
  const was = PROGRESS[current];
  const now = PROGRESS[computed];
  if (was !== undefined && now !== undefined && now < was) return { stage: current, kept: true };
  return { stage: computed, kept: false };
}

/** Where a tier puts the lead, before the no-going-back rule. */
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
    await recordConsent(lead.id, "whatsapp_optin", "whatsapp:inbound", { via });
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
  /** Who saved it: the WhatsApp agent (default) or the family page. */
  source: Extract<QualSource, "KIPPS_AGENT" | "FAMILY_PAGE"> = "KIPPS_AGENT",
): Promise<{ result: SaveResult; persisted: Promise<void> } | { error: "invalid_phone" }> {
  const phone = normalizePhone(q.phone);
  if (!phone.ok) return { error: "invalid_phone" };

  // Take this phone's place in the queue before the first await, so a second save that arrives at the
  // same moment waits for this one to be written instead of reading the same old lead.
  const slot = reserve(phone.e164);
  try {
    await slot.turn;
    return await scoreAndPersist(q, raw, phone.e164, slot.release, source);
  } finally {
    slot.release(); // no-op once the write has been handed over
  }
}

/** How long a save waits for Kipps' STOP check. Kipps gives the whole function call 5 s. */
const STOP_CHECK_MS = 2_000;

/**
 * The STOP watch reads the chat every 30 s, so a save can land first: on 22 Dec a visit asked for right after a
 * STOP was booked 3 s before the watch saw it, and the rep got a card for a buyer who had opted out. A save that
 * would book a visit or a call reads the chat itself. Kipps slow or down: carry on, the watch still closes the lead.
 */
async function closedByStop(lead: Lead, q: QualificationPayload, source: Extract<QualSource, "KIPPS_AGENT" | "FAMILY_PAGE">): Promise<Lead> {
  if (source !== "KIPPS_AGENT" || lead.stage === "OPTOUT" || !(q.visit_slot || q.call_request)) return lead;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), STOP_CHECK_MS)));
  const stopped = await Promise.race([stoppedOnWhatsApp(lead), late]).finally(() => clearTimeout(timer));
  return stopped ? prisma.lead.findUniqueOrThrow({ where: { id: lead.id } }) : lead;
}

/** One flat size, and the project has none of it. */
const onlyAsked = (bhk: string | null | undefined) => Boolean(bhk && /^\D*\d\D*$/.test(bhk) && !unitFor(bhk));

async function scoreAndPersist(
  input: QualificationPayload,
  raw: unknown,
  e164: string,
  release: (work: Promise<unknown>) => void,
  source: Extract<QualSource, "KIPPS_AGENT" | "FAMILY_PAGE">,
): Promise<{ result: SaveResult; persisted: Promise<void> }> {
  const found = await findOrCreateLead(e164, input);
  const { created } = found;
  const lead = await closedByStop(found.lead, input, source);
  // "4 BHK ka price?" from a 3 BHK buyer is a question about a flat we don't have, not a new wish.
  const q = lead.bhk && onlyAsked(input.bhk) ? { ...input, bhk: undefined } : input;

  // Once the family has answered on the family page, a later chat line ("wife se puchna hai") can't undo it.
  const familyAnswered = lead.decisionMaker === FAMILY_DECISION;
  const decisionMaker = familyAnswered ? FAMILY_DECISION : (q.decision_maker ?? lead.decisionMaker ?? undefined);

  // A slot booked in an earlier save still counts: a later save without it must not drop the visit.
  // After a STOP nothing is booked (see STOPPED_EARLIER in hooks.ts); once they write START the slot is read again.
  const asked = lead.stage === "OPTOUT" ? null : await bookingFrom(q.visit_slot, lead);
  // A time that has gone, or 3 am: no booking, and the agent is told to ask for another one.
  const badSlot = asked && q.visit_slot ? slotProblem(q.visit_slot) : null;
  const booking = badSlot ? null : asked;
  const visitText = booking?.text ?? lead.visitSlotText ?? undefined;
  // Same for the other answers: the agent saves twice per chat, and the second save often carries only
  // what changed ("payment plan bhejo"). Without these a WARM lead fell to COLD and lost its nurture.
  // An answer we can't read ("not specified", "abhi") is no answer: on 20 Dec one took a buyer from 83 to 65.
  const timelineSaid = parseTimeline(q.timeline) !== undefined ? q.timeline : undefined;
  const loanSaid = [undefined, "unknown"].includes(parseFinancing(q.loan_status)) ? undefined : q.loan_status;
  const known = {
    timeline: timelineSaid ?? (lead.timelineMonths != null ? `${lead.timelineMonths} months` : q.timeline),
    loan_status: loanSaid ?? lead.loanStatus ?? q.loan_status ?? undefined,
    decision_maker: decisionMaker,
    purpose: q.purpose ?? lead.purpose ?? undefined,
  };
  const signals = signalsFromQualification(
    { ...q, ...known, visit_slot: visitText },
    { source: lead.sources[0], enquiryCount: lead.enquiryCount, budget: lead.budget, bhk: lead.bhk, location: lead.location },
  );
  // Loan Mitra: income, EMIs and savings (this save's, else the ones saved before) against the price.
  const loan = loanFor(q, lead);
  const result = scoreLead({ ...signals, ...(loan ? { affordability: loan.fits } : {}) });
  const why = result.tier === "JUNK" ? result.reasons.join("; ") : whyHot(result);
  const optout = signals.disqualifier === "optout";
  const { stage, kept } = settleStage(lead.stage, nextStage(lead, result, Boolean(visitText), optout));
  const theirs = kippsTier(q.lead_status);
  const timeline = parseTimeline(q.timeline);
  const openQuestion = q.open_question ? await isNewOpenQuestion(lead.id, q.open_question) : undefined;

  const update: Prisma.LeadUpdateInput = {
    // Kept at a later stage: the tier, score and reason that put it there stay too.
    ...(kept ? {} : { tier: stage === "OPTOUT" ? "JUNK" : result.tier, leadScore: result.score, stage, whyHot: why }),
    // The chat is fresher than the form: its answers win.
    ...(q.name && !lead.firstName ? { firstName: q.name } : {}),
    ...(q.budget ? { budget: q.budget } : {}),
    ...(q.bhk ? { bhk: q.bhk } : {}),
    ...(q.locality ? { location: q.locality } : {}),
    ...(typeof timeline === "number" ? { timelineMonths: Math.round(timeline) } : {}),
    ...(loanSaid || (q.loan_status && !lead.loanStatus) ? { loanStatus: q.loan_status } : {}),
    ...(q.purpose ? { purpose: q.purpose } : {}),
    ...(q.decision_maker && !familyAnswered ? { decisionMaker: q.decision_maker } : {}),
    ...(booking
      ? {
          visitSlotText: booking.text,
          visitSlot: booking.at,
          // A second visit starts fresh: without this its "Pahunch gaya" would be ignored.
          ...(lead.visitAttendedAt ? { visitAttendedAt: null, visitFeedback: null } : {}),
        }
      : {}),
    ...(result.tier === "JUNK" ? { junkReason: `agent:${signals.disqualifier}` } : {}),
    ...(q.objection ? { objection: objectionText(q.objection) ?? null } : {}),
    ...(loan
      ? {
          monthlyIncome: loan.income,
          existingEmi: loan.emi ?? null,
          savingsInr: loan.savings ?? null,
          affordability: loan.fits,
          downPaymentGapInr: loan.check.gapInr,
        }
      : {}),
    // The buyer messaged first and Riya answered: that reply is our first contact (speed to lead).
    ...(lead.firstContactAt ? {} : { firstContactAt: new Date() }),
    // Every save is the buyer talking: the 7-day follow-up window restarts.
    lastInboundAt: new Date(),
  };

  // The lock covers only the DB write: the next save for this phone needs this lead's new state, not this
  // save's WhatsApp sends. Waiting on those (rep card, confirmation, contact refresh) could push the next
  // save past Kipps' ~5 sec limit. Duplicates can't come from the sends running side by side: one PENDING
  // escalation per lead is a DB rule, follow-ups are unique per lead and kind, and the next save compares
  // against the lead as this one wrote it.
  const written = (async () => {
    const [, , updated] = await prisma.$transaction([
      prisma.qualification.create({
        data: {
          leadId: lead.id,
          source,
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
          payload: { source, tier: result.tier, score: result.score, stage, keptStage: kept, kippsTier: theirs, kippsScore: q.lead_score ?? null, reasons: result.reasons },
        },
      }),
    ]);
    // Not a handoff: the expert answers it later, the chat goes on. Shown on the lead page and the rep card.
    if (openQuestion) {
      await prisma.event.create({ data: { leadId: lead.id, type: "qual.open_question", payload: { question: q.open_question, source } } });
    }
    return updated;
  })();
  const persisted = written.then(async (updated) => {
    if (stage === "OPTOUT" && lead.stage !== "OPTOUT") {
      // Riya saved the STOP before the worker read it from the chat: the same log entries either way.
      const at = new Date().toISOString();
      await prisma.event.create({ data: { leadId: lead.id, type: "lead.optout", payload: { source: "agent_save", at } } });
      await recordConsent(lead.id, "optout", "whatsapp_stop", { at });
    }
    if (result.tier === "HOT" && stage !== "OPTOUT") await openEscalation(lead.id, { routine: lead.tier === "HOT" && !booking, news: lead.tier !== "HOT" || Boolean(booking), visitChanged: Boolean(booking) });
    await afterQualification(lead, updated).catch((err) => logger.error({ err, leadId: lead.id }, "follow-up planning failed"));
    // "Pasand nahi aayi" → Riya asked why → this save carries it: the rep's card goes now, with the objection.
    if (q.objection) {
      await prisma.event.create({ data: { leadId: lead.id, type: "visit.objection", payload: { objection: updated.objection } } });
      await objectionSaved(updated).catch((err) => logger.error({ err, leadId: lead.id }, "feedback card failed"));
    }
    refreshKippsContact(lead.id);
  });
  release(written);

  // What the agent is told is where the lead now stands, so a kept HOT lead isn't handled as WARM in the chat.
  const shown = kept
    ? { tier: lead.tier ?? result.tier, score: lead.leadScore ?? result.score, whyHot: lead.whyHot ?? why }
    : { tier: result.tier, score: result.score, whyHot: why };
  const noted = q.open_question ? { openQuestion: openQuestion ? ("noted" as const) : ("already_noted" as const) } : {};
  const said = loan && (q.monthly_income || q.existing_emi || q.savings) ? { loanCheck: loanCheckText(loan.check) } : {};
  const sheet = q.wants_cost_sheet ? costSheet(input.bhk ?? lead.bhk) : null;
  if (sheet) Object.assign(said, { costSheet: costSheetText(sheet, env.PROJECT_RERA, env.PROJECT_POSSESSION) });
  return { result: { leadId: lead.id, created, ...shown, stage, kippsTier: theirs, visitBooked: Boolean(visitText), visitAt: (booking ? booking.at : lead.visitSlot) ?? undefined, newBooking: Boolean(booking), movedFrom: (booking?.at && lead.visitSlot && lead.visitSlot > new Date() && lead.visitSlot.getTime() !== booking.at.getTime() && lead.visitSlot) || undefined, wasHot: lead.tier === "HOT", ...(badSlot ? { badSlot } : {}), ...noted, ...said }, persisted };
}

/**
 * The booking this save makes or moves, or null when it leaves the visit as it is. Riya sends every answer she
 * knows with each save, so the same slot comes back days later: "Saturday 4pm" read again on Sunday would move
 * a finished visit to next week. The same words, or the same time said differently, are the same booking,
 * unless the buyer asked to reschedule and nothing was planned since.
 */
async function bookingFrom(text: string | undefined, lead: Lead): Promise<{ text: string; at: Date | null } | null> {
  if (!text) return null;
  const at = parseVisitSlot(text);
  const booking = { text: datedSlot(text, at), at };
  if (!lead.visitSlotText) return booking;
  // The lead keeps the date ("Sun 20 Dec, 4pm"), the saves keep the words: "kal 4 baje" sent again tomorrow is this visit.
  // Only words that meant this visit when they were saved: a save that was refused (after a STOP, or 3 am) keeps its
  // words too, and on 20 Dec asking for that slot again was taken as "already booked" and never saved.
  const saves = await prisma.qualification.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" }, take: 50, select: { fields: true, createdAt: true } });
  const key = questionKey(text);
  const booked = lead.visitSlot?.getTime();
  const sameWords =
    (lead.visitSlotText && questionKey(lead.visitSlotText) === key) ||
    saves.some((s) => {
      const words = (s.fields as { visit_slot?: unknown } | null)?.visit_slot;
      return typeof words === "string" && questionKey(words) === key && booked !== undefined && parseVisitSlot(words, s.createdAt)?.getTime() === booked;
    });
  // "Sat 4pm" for a visit that was last Saturday 4 pm now parses to the next one: still that visit, unless they say "next".
  const weeks = at && lead.visitSlot ? (at.getTime() - lead.visitSlot.getTime()) / (7 * 86_400_000) : NaN;
  const sameTime = weeks === 0 || (Number.isInteger(weeks) && !/\b(next|agle|agla|agli)\b|\d{4}|\b\d{1,2}(st|nd|rd|th)?\s+[a-z]{3}/i.test(text));
  if (!sameWords && !sameTime) return booking;
  return (await rescheduleOpen(lead.id)) ? booking : null;
}

/**
 * The price Loan Mitra checks against: the buyer's own budget, else the project's lowest price.
 * Null without an income: nothing to check.
 */
function loanFor(
  q: QualificationPayload,
  lead: Lead,
): { check: LoanCheck; fits: LoanCheck["fits"]; income: number; emi?: number; savings?: number } | null {
  // "Salary 0 hai" is an answer: the income saved earlier must not stand in for it.
  const zero = noIncome(q.monthly_income);
  const income = zero ? 0 : (parseMonthlyInr(q.monthly_income) ?? lead.monthlyIncome ?? undefined);
  if (!income && !zero) return null;
  const emi = parseEmiInr(q.existing_emi) ?? lead.existingEmi ?? undefined;
  const savings = parseSavingsInr(q.savings) ?? lead.savingsInr ?? undefined;
  const priceInr = loanPrice(q.budget ?? lead.budget, q.bhk ?? lead.bhk);
  const check = loanCheck({ priceInr, monthlyIncome: income ?? 0, existingEmi: emi, savingsInr: savings });
  return { check, fits: check.fits, income: income ?? 0, emi, savings };
}

export function loanPrice(budget: string | null | undefined, bhk: string | null | undefined): number {
  return parseBudgetInr(budget) ?? unitFor(bhk)?.priceMinInr ?? DEMO_PROJECT.budgetMinInr;
}

/** False when this lead already has the same open question (the agent often repeats a save). */
export async function isNewOpenQuestion(leadId: string, question: string): Promise<boolean> {
  const key = questionKey(question);
  const earlier = await prisma.event.findMany({ where: { leadId, type: "qual.open_question" }, select: { payload: true }, take: 50 });
  return !earlier.some((e) => questionKey(String((e.payload as { question?: unknown } | null)?.question ?? "")) === key);
}
