import { normalizePhone, qualificationPayloadSchema, romanizeHindi } from "@chhaano/shared";
import { env } from "../env.js";
import { isStartMessage, isStopMessage, kipps, type KippsChat, type KippsChatMessage } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { datedSlot, parseVisitSlot, slotProblem } from "./followUpService.js";
import { saveQualification } from "./qualificationService.js";

/** Only a line this recent counts, so a restart does not act on old chats. */
export const VISIT_CLAIM_MAX_AGE_MS = 30 * 60 * 1000;
/** Riya's own save gets this long to be written before we take it as missing. */
export const VISIT_CLAIM_GRACE_MS = 15 * 1000;

export interface VisitClaim {
  phone: string;
  /** "Tue 29 Dec, 11am" */
  slot: string;
  visitAt: Date;
  /** When the buyer asked for this slot. */
  askedAt: Date;
  /** When Riya said it is booked. */
  at: Date;
}

const CLOCK = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|baje)\b|\b\d{1,2}:\d{2}\b/gi;
/** "note kar liya hai", "book ho gaya", "confirm hai", "scheduled hai" */
const BOOKED =
  /\b(?:note|book|schedule|fix|confirm|reschedule)\w*\s+(?:kar\s+(?:li|di)\w*|kar\s+rah[ia]\s+h\w+|ho\s+ga[yi]\w*)|\b(?:confirm(?:ed)?|scheduled|booked|fixed|pakk[ai])\s+h(?:ai|ain|o)\b/i;
const NOT_BOOKED = /\b(?:nahi|nahin|nhi|not|agar|jab|if)\b/i;
const YES = /^\W*(?:haa?n?|ji|yes|yep|ok(?:ay)?|theek|thik|done|confirm|pakka|sure|bilkul|chalega)\b/i;

const textOf = (m: KippsChatMessage) => romanizeHindi(String(m.content ?? "").replace(/^\s*button:\s*/i, ""));
/** Riya's sentences, "?" kept. "||" is how Kipps joins her bubbles. */
const sentences = (text: string) => text.replace(/\|\|/g, "\n").split(/(?<=[!?\n।])|(?<=\.)(?!\d)/);

/** The one day and time a text names, read from when it was said. Null for no time, or two ("Sat 11am ya Sun 4pm"). */
function slotIn(text: string, said: Date): Date | null {
  return text.match(CLOCK)?.length === 1 ? parseVisitSlot(text, said) : null;
}

/** The slot Riya offered just before message i, as a question: "Tuesday 29 December, 11am par karna chahenge?" */
function offeredBefore(msgs: readonly KippsChatMessage[], i: number): Date | null {
  for (let j = i - 1; j >= 0 && msgs[j]!.role === "assistant"; j--) {
    for (const s of sentences(textOf(msgs[j]!)).reverse()) {
      const at = s.includes("?") ? slotIn(s, msgs[j]!.at) : null;
      if (at) return at;
    }
  }
  return null;
}

/** The slot the buyer asks for in message i: in their words, or a yes to the one Riya offered. */
function askedSlot(msgs: readonly KippsChatMessage[], i: number): Date | null {
  const text = textOf(msgs[i]!);
  return slotIn(text, msgs[i]!.at) ?? (YES.test(text) && !NOT_BOOKED.test(text) ? offeredBefore(msgs, i) : null);
}

/** "11 baje kar do" about a day already agreed on. */
function sameTimeOn(visitAt: Date, text: string, said: Date): boolean {
  if (text.match(CLOCK)?.length !== 1 || parseVisitSlot(text, said)) return false;
  const day = datedSlot("", visitAt).split(",")[0];
  return parseVisitSlot(`${day} ${text}`, said)?.getTime() === visitAt.getTime();
}

/** The booking Riya confirms in message i, and when the buyer asked for it. Null when the buyer never did. */
function claimIn(msgs: readonly KippsChatMessage[], i: number): Omit<VisitClaim, "phone"> | null {
  const line = msgs[i]!;
  for (const s of sentences(textOf(line)).reverse()) {
    if (s.includes("?") || NOT_BOOKED.test(s) || !BOOKED.test(s)) continue;
    const users = msgs.map((m, j) => ({ m, j })).filter(({ m, j }) => m.role === "user" && j < i).reverse();
    let visitAt = slotIn(s, line.at);
    let asked = visitAt ? users.find(({ m, j }) => askedSlot(msgs, j)?.getTime() === visitAt!.getTime() || sameTimeOn(visitAt!, textOf(m), m.at)) : undefined;
    // "Slot note kar liya." names no time: it is the one the buyer has just asked for.
    if (!visitAt && !s.match(CLOCK) && /\b(?:slot|visit)\b/i.test(s) && users[0]) {
      visitAt = askedSlot(msgs, users[0].j);
      asked = users[0];
    }
    if (visitAt && asked) return { slot: datedSlot("", visitAt), visitAt, askedAt: asked.m.at, at: line.at };
  }
  return null;
}

/** Had the buyer said STOP, with no START since, when they wrote at `at`? Nothing asked for then is booked later. */
function stoppedAt(msgs: readonly KippsChatMessage[], at: Date): boolean {
  for (let j = msgs.length - 1; j >= 0; j--) {
    const m = msgs[j]!;
    if (m.role !== "user" || m.at >= at) continue;
    if (isStopMessage(m.content)) return true;
    if (isStartMessage(m.content)) return false;
  }
  return false;
}

/** Per chat, the last visit Riya confirmed that the buyer had asked for. */
export function visitClaimsInChats(chats: readonly KippsChat[], now: Date): VisitClaim[] {
  const out: VisitClaim[] = [];
  for (const chat of chats) {
    const msgs = [...chat.messages].sort((a, b) => a.at.getTime() - b.at.getTime());
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i]!.role !== "assistant") continue;
      const age = now.getTime() - msgs[i]!.at.getTime();
      if (age > VISIT_CLAIM_MAX_AGE_MS) break;
      const claim = claimIn(msgs, i);
      if (!claim) continue;
      if (stoppedAt(msgs, claim.askedAt)) break;
      if (age >= VISIT_CLAIM_GRACE_MS) out.push({ phone: chat.phone, ...claim });
      break;
    }
  }
  return out;
}

/** Was a visit booked or moved (chat or family page), or a new time asked for, since the buyer named this slot? */
async function visitChangedSince(leadId: string, since: Date): Promise<boolean> {
  const e = await prisma.event.findFirst({
    where: {
      leadId,
      createdAt: { gte: since },
      OR: [{ type: "visit.reschedule_requested" }, { type: { in: ["followup.planned", "followup.skipped"] }, payload: { path: ["kind"], equals: "visit_check" } }],
    },
    select: { id: true },
  });
  return Boolean(e);
}

/**
 * Riya sometimes tells the buyer "Tuesday 29 December 11am note kar liya" without calling save_qualification, so
 * the old slot stays and no rep hears of it (20 Dec, right after a STOP). The worker compares what she said with
 * the lead, and saves the visit itself the way her function would: confirmation, reminders and rep card follow.
 * Each line is acted on once (`visit.from_chat`). Only a slot the buyer asked for counts, never one she recalls.
 */
export async function detectUnsavedVisits(now = new Date(), loadChats?: () => Promise<KippsChat[]>): Promise<number> {
  if (!loadChats) {
    if (!kipps.isConfigured() || !env.KIPPS_WHATSAPP_AGENT_ID) return 0;
    loadChats = () => kipps.recentChats();
  }
  const claims = visitClaimsInChats(await loadChats(), now);
  if (claims.length === 0) return 0;
  const reps = new Set((await prisma.rep.findMany({ select: { phone: true } })).map((r) => r.phone));
  let saved = 0;
  for (const c of claims) {
    const phone = normalizePhone(c.phone);
    if (!phone.ok || reps.has(phone.e164) || slotProblem(c.slot, now)) continue;
    try {
      const lead = await prisma.lead.findUnique({ where: { phone: phone.e164 } });
      if (lead) {
        if (lead.isSimulated || lead.stage === "OPTOUT" || lead.stage === "JUNK" || c.askedAt < lead.createdAt) continue;
        if (lead.visitSlot?.getTime() === c.visitAt.getTime() || (await visitChangedSince(lead.id, c.askedAt))) continue;
        const done = await prisma.event.findFirst({ where: { leadId: lead.id, type: "visit.from_chat", payload: { path: ["at"], equals: c.at.toISOString() } }, select: { id: true } });
        if (done) continue;
      }
      const raw = { phone: phone.e164, visit_slot: c.slot, via: "visit_watch" };
      const res = await saveQualification(qualificationPayloadSchema.parse(raw), raw);
      if ("error" in res) continue;
      await res.persisted;
      await prisma.event.create({ data: { leadId: res.result.leadId, type: "visit.from_chat", payload: { slot: c.slot, at: c.at.toISOString(), was: lead?.visitSlotText ?? null } } });
      saved++;
      logger.info({ leadId: res.result.leadId, slot: c.slot }, "visit confirmed in the chat but not saved by the agent: saved now");
    } catch (err) {
      logger.warn({ err, leadPhone: `…${phone.e164.slice(-4)}` }, "saving a visit confirmed in the chat failed");
    }
  }
  return saved;
}
