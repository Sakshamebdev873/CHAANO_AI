import { z } from "zod";
import { parseBuyerTap } from "./buyerTap";
import { romanizeHindi } from "./hindi";
import { parseBudgetInr } from "./kipps";
import {
  PAYS_RENT,
  type Disqualifier,
  type LeadSignals,
  detectDisqualifier,
  parseCarpet,
  parseDecisionMaker,
  parseFinancing,
  parseMotivation,
  parsePossession,
  parseTimeline,
} from "./score";

/** LLM tools fill unknown slots with "null", "N/A", "-"... Treat all of those as missing. */
const BLANK = /^(|null|none|nil|n\/?a|-+|undefined|not (given|shared|mentioned)|nahi bataya)$/i;

/** Cut to n characters without splitting an emoji in two: Postgres refuses half of one inside JSON. */
export const cut = (s: string, n: number) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");

const text = z
  .union([z.string(), z.number(), z.boolean(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === false) return undefined;
    const s = String(v).trim();
    return BLANK.test(s) ? undefined : cut(s, 500);
  });

/** "no", "not booked yet", "pending"... in a slot field mean no visit, not a slot called "no". */
const NO_SLOT = /^(no|nope|nahi|nahin|false|pending|tbd|tba|later|baad mein|abhi nahi|not (yet|booked|scheduled|fixed|decided)( yet)?)[.!]*$/i;

const DAY_OR_TIME =
  /\d|\b(?:sun|mon|tues?|wed|thurs?|fri|sat|(?:sun|mon|tues|wednes|thurs|fri|satur)day|ravi[vw]aa?r|itwaa?r|som[vw]aa?r|mangal[vw]aa?r|budh[vw]aa?r|guru[vw]aa?r|shukra[vw]aa?r|shani[vw]aa?r|aaj|today|kal|tomorrow|parson?|weekend|week|hafte|subah|morning|shaam|sham|evening|dopahar|afternoon|jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)\b/i;
const CLOCK = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|baje)\b|\b\d{1,2}:\d{2}\b/i;
const DOUBT = /\b(?:nahi|nahin|nhi|not|cannot|can'?t|unable|mushkil|cancel|shayad|maybe|later|baad mein|soch\w*|decide)\b/i;
const WILL_TELL = /\bbata(?:t[aie]|un?ga|un?gi|enge|yenge|ati|dunga|dungi)\b|\b(?:will|let you) (?:tell|know|confirm)\b/i;

/**
 * Does this slot text name a day or a time? An LLM fills the field with whatever the buyer said, and
 * "pata nahi", "nahi aa sakta" or "kal bataunga" used to book a visit, make the lead HOT and card the rep.
 */
export function namesVisitTime(raw: string): boolean {
  const t = romanizeHindi(raw);
  if (NO_SLOT.test(t.trim()) || !DAY_OR_TIME.test(t) || WILL_TELL.test(t)) return false;
  return CLOCK.test(t) || !DOUBT.test(t);
}
const slot = text.transform((s) => (s === undefined || !namesVisitTime(s) ? undefined : s));

/** "not interested", "no, not soon", "abhi nahi" do not mean "will visit". */
const NOT_COMING = /^(no|nope|nahi|nahin)\b|not (interested|soon|now|sure|coming|planning)|abhi nahi|nahi aa/i;
const COMING = /soon|jaldi|weekend|aaunga|aayenge|will (visit|come)|yes|haan|interested/i;

const flag = z
  .union([z.boolean(), z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return undefined;
    if (typeof v === "boolean") return v;
    return /^(true|yes|haan|ha|y|1)$/i.test(String(v).trim());
  });

const count = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  });

/**
 * What the WhatsApp agent's `save_qualification` API Function POSTs to /hooks/kipps/qualification.
 * We write that function's config ourselves, but the values come from an LLM, so every field is loose:
 * free Hinglish text that the parsers in score.ts read. Unknown extra keys are kept for the audit log.
 */
export const qualificationPayloadSchema = z
  .object({
    phone: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(6, "phone is required")),
    name: text,
    budget: text,
    /** "3BHK" as typed; "तीन BHK" (voice STT) → "3 BHK", so cards and the cost sheet can read it. */
    bhk: text.transform((s) => (s && /[ऀ-ॿ]/.test(s) ? romanizeHindi(s).replace(/\bbhk\b/, "BHK") : s)),
    locality: text,
    carpet: text,
    /** "2 mahine", "0-3 months", "next year", "bas dekh raha" */
    timeline: text,
    /** "self use, shaadi ke baad", "investment" */
    purpose: text,
    /** "own funds", "loan pre-approved", "eligibility check", "pata nahi" */
    loan_status: text,
    /** "khud", "wife ke saath aayenge", "parents decide karenge" */
    decision_maker: text,
    /** "ready to move", "under construction", "koi bhi" */
    possession: text,
    /** The booked slot, as the agent wrote it ("Sat 21 Dec, 11am") or ISO. */
    visit_slot: slot,
    /** Said they will come, no slot yet. */
    visit_intent: text,
    nri: flag,
    rents_nearby: flag,
    /** Anything else the lead said that matters ("main broker hoon", "rent pe chahiye"). */
    notes: text,
    /**
     * A question the agent could not answer from the Knowledge Base ("photos bhejo", "kaunsa floor khali hai").
     * Noted for the expert; the chat goes on. Not a handoff.
     */
    open_question: text.transform((s) => s && cut(s, 300)),
    /** The buyer asked for a call ("mujhe call karo"): the AI calls them (consent logged). */
    call_request: flag,
    /** Loan Mitra: monthly take-home ("90k", "1.2 lakh"), EMIs already paid, savings for the down payment. */
    monthly_income: text,
    existing_emi: text,
    savings: text,
    /** The buyer asked the price or the total cost: the reply carries the Sach Sheet (all-in cost) line. */
    wants_cost_sheet: flag,
    /** After the visit: what the buyer did not like ("bahut mehenga hai"). */
    /** The feedback button itself ("Pasand nahi aayi") is not a reason: Riya is about to ask for one. */
    objection: text.transform((s) => (parseBuyerTap(s)?.startsWith("feedback_") ? undefined : s && cut(s, 300))),
    /** broker / rent / commercial / other_city / student / job_seeker / competitor / optout */
    disqualifier: text,
    /** Questions the lead actually answered. */
    answers: count,
    /** Minutes between our opener and their first reply, if the agent knows it. */
    reply_minutes: count,
    /** Kipps Lead Qualification output, when the workflow sends it along. */
    lead_score: count,
    lead_status: text,
    summary: text,
    conversation_id: text,
  })
  .passthrough();

export type QualificationPayload = z.output<typeof qualificationPayloadSchema>;

const DQ = new Set<Disqualifier>(["broker", "rent", "commercial", "other_city", "student", "job_seeker", "competitor", "optout"]);

function disqualifierOf(q: QualificationPayload): Disqualifier | undefined {
  const explicit = q.disqualifier?.toLowerCase().replace(/^junk:/, "").replace(/[\s-]+/g, "_");
  if (explicit && DQ.has(explicit as Disqualifier)) return explicit as Disqualifier;
  return detectDisqualifier(q.disqualifier) ?? detectDisqualifier(q.notes) ?? detectDisqualifier(q.purpose);
}

/** Turn an agent save into rubric signals. `lead` fills what the chat did not cover (form budget, source). */
export function signalsFromQualification(
  q: QualificationPayload,
  lead: { source?: string; enquiryCount?: number; budget?: string | null; bhk?: string | null; location?: string | null } = {},
): LeadSignals {
  const visitSoon = Boolean(q.visit_intent && !NOT_COMING.test(q.visit_intent) && COMING.test(q.visit_intent));
  return {
    timeline: parseTimeline(q.timeline),
    budgetInr: parseBudgetInr(q.budget) ?? parseBudgetInr(lead.budget),
    visitSlot: q.visit_slot ?? null,
    visitSoon,
    financing: parseFinancing(q.loan_status),
    decisionMaker: parseDecisionMaker(q.decision_maker),
    bhk: q.bhk ?? lead.bhk ?? undefined,
    carpetSqft: parseCarpet(q.carpet),
    locality: q.locality ?? lead.location ?? undefined,
    possessionPref: parsePossession(q.possession),
    replyMinutes: q.reply_minutes,
    answers: q.answers ?? countAnswers(q),
    replied: true,
    source: lead.source,
    enquiryCount: lead.enquiryCount,
    motivation: parseMotivation(q.purpose),
    rentsNearby: q.rents_nearby ?? PAYS_RENT.test(`${q.purpose ?? ""} ${q.notes ?? ""}`.toLowerCase()),
    isNri: q.nri ?? false,
    disqualifier: disqualifierOf(q),
  };
}

/** When the agent does not count, every answered rubric question counts as one. */
function countAnswers(q: QualificationPayload): number {
  return [q.budget, q.bhk, q.timeline, q.purpose, q.loan_status, q.decision_maker, q.possession, q.visit_slot ?? q.visit_intent].filter(Boolean).length;
}

/**
 * Two open questions are the same if they match after case, spacing and punctuation are ignored, so
 * "Photos bhejo?" and "photos  bhejo" are noted once.
 */
export function questionKey(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
