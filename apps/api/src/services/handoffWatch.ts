import { normalizePhone } from "@chhaano/shared";
import { env } from "../env.js";
import { afterPrevious, chain } from "../lib/background.js";
import { isHandoffLine, kipps, type KippsChat } from "../lib/kipps.js";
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

export interface HandoffSeen {
  phone: string;
  at: Date;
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
  const seen = handoffsInChats(await loadChats(), now);
  let handed = 0;
  for (const h of seen) {
    const phone = normalizePhone(h.phone);
    if (!phone.ok) continue;
    const e164 = phone.e164;
    await afterPrevious(e164);
    const work = (async () => {
      const existing = await prisma.lead.findUnique({ where: { phone: e164 } });
      if (existing && (await recentHandoff(existing.id, h.at))) return false;
      const lead = existing ?? (await findOrCreateLead(e164, {}, "handoff_line")).lead;
      await handOffToHuman(lead.id, handoffReason(h.note), h.note, "agent_line");
      refreshKippsContact(lead.id, ["human-handoff"]);
      return true;
    })();
    chain(e164, work);
    try {
      if (await work) {
        handed += 1;
        logger.info({ leadPhone: `…${e164.slice(-4)}`, at: h.at.toISOString() }, "handoff picked up from the agent's reply");
      }
    } catch (err) {
      logger.warn({ err, leadPhone: `…${e164.slice(-4)}` }, "handoff from the agent's reply failed");
    }
  }
  return handed;
}
