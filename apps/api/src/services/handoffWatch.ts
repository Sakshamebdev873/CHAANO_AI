import { normalizePhone } from "@chhaano/shared";
import { env } from "../env.js";
import { serialize } from "../lib/background.js";
import { asksForPerson, isHandoffLine, kipps, type KippsChat } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { handOffToHuman, handoffReason } from "./escalationService.js";
import { refreshKippsContact } from "./kippsSync.js";
import { findOrCreateLead } from "./qualificationService.js";

/** Only a handoff line this recent counts, so a restart does not hand over chats from days ago. */
export const HANDOFF_MAX_AGE_MS = 2 * 60 * 60 * 1000;
/** A handoff already logged this close before the line (e.g. by the notify_handoff hook) is the same one. */
const SAME_HANDOFF_MS = 5 * 60 * 1000;

/** A handoff for this lead already logged from SAME_HANDOFF_MS before `around` onwards. */
export async function recentHandoff(leadId: string, around = new Date()): Promise<boolean> {
  const done = await prisma.event.findFirst({
    where: { leadId, type: "human.handoff", createdAt: { gte: new Date(around.getTime() - SAME_HANDOFF_MS) } },
    select: { id: true },
  });
  return Boolean(done);
}

/** Riya gets this long to say her handoff line after the buyer asks for a person, before Express steps in. */
export const BUYER_ASK_GRACE_MS = 3 * 60 * 1000;

/** Any handoff for this lead since `since` (one per buyer per HANDOFF_MAX_AGE_MS from their words alone). */
async function handoffSince(leadId: string, since: Date): Promise<boolean> {
  const done = await prisma.event.findFirst({ where: { leadId, type: "human.handoff", createdAt: { gte: since } }, select: { id: true } });
  return Boolean(done);
}

export interface HandoffSeen {
  phone: string;
  at: Date;
  /** agent_line: Riya said her handoff line. buyer_words: the buyer asked for a person and she didn't. */
  source?: "agent_line" | "buyer_words";
  /** The buyer's message just before Riya's line, e.g. "Mujhe kisi insaan se baat karni hai". */
  note?: string;
}

/** Per chat, Riya's latest handoff line within maxAgeMs, with what the buyer said just before it. */
export function handoffsInChats(chats: readonly KippsChat[], now: Date, maxAgeMs = HANDOFF_MAX_AGE_MS): HandoffSeen[] {
  const out: HandoffSeen[] = [];
  for (const chat of chats) {
    const msgs = [...chat.messages].sort((a, b) => a.at.getTime() - b.at.getTime());
    let idx = -1;
    msgs.forEach((m, i) => {
      if (m.role === "assistant" && isHandoffLine(m.content)) idx = i;
    });
    const line = msgs[idx];
    if (!line || now.getTime() - line.at.getTime() > maxAgeMs) continue;
    const asked = msgs.slice(0, idx).reverse().find((m) => m.role === "user");
    const note = String(asked?.content ?? "").replace(/^\s*button:\s*/i, "").trim().slice(0, 200);
    out.push({ phone: chat.phone, at: line.at, ...(note ? { note } : {}) });
  }
  return out;
}

/**
 * Per chat, the buyer's latest ask for a person ("insaan se baat karni hai") that Riya did not answer with
 * her handoff line within BUYER_ASK_GRACE_MS: she reworded it beyond what isHandoffLine knows, or skipped it.
 * Asks younger than the grace are left for the next tick, so the line (when it comes) wins.
 */
export function unansweredAsks(chats: readonly KippsChat[], now: Date, maxAgeMs = HANDOFF_MAX_AGE_MS): HandoffSeen[] {
  const out: HandoffSeen[] = [];
  for (const chat of chats) {
    const msgs = [...chat.messages].sort((a, b) => a.at.getTime() - b.at.getTime());
    let idx = -1;
    msgs.forEach((m, i) => {
      if (m.role === "user" && asksForPerson(m.content)) idx = i;
    });
    const ask = msgs[idx];
    if (!ask) continue;
    const age = now.getTime() - ask.at.getTime();
    if (age > maxAgeMs || age < BUYER_ASK_GRACE_MS) continue;
    if (msgs.slice(idx + 1).some((m) => m.role === "assistant" && isHandoffLine(m.content))) continue;
    const note = String(ask.content ?? "").replace(/^\s*button:\s*/i, "").trim().slice(0, 200);
    out.push({ phone: chat.phone, at: ask.at, source: "buyer_words", ...(note ? { note } : {}) });
  }
  return out;
}

/**
 * Riya says "Main hamare property expert ko jod rahi hoon…" when she hands a chat to a person, but Kipps
 * does not reliably run her notify_handoff function. So the worker reads the recent chats and does the
 * handoff itself: timeline event, rep card with the reason, `human-handoff` tag on the Kipps contact.
 * Each line is handled once: a handoff logged from SAME_HANDOFF_MS before the line onwards means it is done.
 */
export async function detectHandoffs(now = new Date(), loadChats?: () => Promise<KippsChat[]>): Promise<number> {
  if (!loadChats) {
    if (!kipps.isConfigured() || !env.KIPPS_WHATSAPP_AGENT_ID) return 0;
    loadChats = () => kipps.recentChats();
  }
  const chats = await loadChats();
  // Riya's line first; then asks she left unanswered, so a reworded or missing line still reaches a rep.
  const seen = [...handoffsInChats(chats, now), ...unansweredAsks(chats, now)];
  let handed = 0;
  for (const h of seen) {
    const phone = normalizePhone(h.phone);
    if (!phone.ok) continue;
    const e164 = phone.e164;
    const fromWords = h.source === "buyer_words";
    const work = serialize(e164, async () => {
      const existing = await prisma.lead.findUnique({ where: { phone: e164 } });
      // A line from an old chat with the same number, before this lead was created, is not about this lead.
      if (existing && h.at < existing.createdAt) return false;
      // From the buyer's words alone: once per lead in HANDOFF_MAX_AGE_MS, so asking again while waiting
      // ("kab baat hogi insaan se?") doesn't send the rep a second card.
      if (existing && (fromWords ? await handoffSince(existing.id, new Date(now.getTime() - HANDOFF_MAX_AGE_MS)) : await recentHandoff(existing.id, h.at))) return false;
      const lead = existing ?? (await findOrCreateLead(e164, {}, fromWords ? "handoff_ask" : "handoff_line")).lead;
      await handOffToHuman(lead.id, handoffReason(h.note), h.note, fromWords ? "buyer_words" : "agent_line");
      refreshKippsContact(lead.id, ["human-handoff"]);
      return true;
    });
    try {
      if (await work) {
        handed += 1;
        logger.info(
          { leadPhone: `…${e164.slice(-4)}`, at: h.at.toISOString(), source: h.source ?? "agent_line" },
          fromWords ? "handoff: buyer asked for a person and the agent didn't hand over" : "handoff picked up from the agent's reply",
        );
      }
    } catch (err) {
      logger.warn({ err, leadPhone: `…${e164.slice(-4)}` }, "handoff from the agent's reply failed");
    }
  }
  return handed;
}
