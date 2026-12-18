import { type BuyerTap, normalizePhone, parseBuyerTap } from "@chhaano/shared";
import { env } from "../env.js";
import { kipps, type KippsChat } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { handleTap } from "./tapHandlers.js";

/** Only a tap this recent counts, so a restart does not replay old taps. */
export const BUYER_TAP_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export interface BuyerTapSeen {
  phone: string;
  tap: BuyerTap;
  at: Date;
}

/** Every buyer tap (role "user") within maxAgeMs across the chats, oldest first. */
export function buyerTapsInChats(chats: readonly KippsChat[], now: Date, maxAgeMs = BUYER_TAP_MAX_AGE_MS): BuyerTapSeen[] {
  const out: BuyerTapSeen[] = [];
  for (const chat of chats) {
    const phone = normalizePhone(chat.phone);
    if (!phone.ok) continue;
    for (const m of chat.messages) {
      if (m.role !== "user") continue;
      if (now.getTime() - m.at.getTime() > maxAgeMs) continue;
      const tap = parseBuyerTap(m.content);
      if (tap) out.push({ phone: phone.e164, tap, at: m.at });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * Worker tick: read the buyers' taps (call offer, visit day, feedback, opt-in) from the same recent chats the
 * other watchers read, and act on each once. A tap is identified by its kind and its time: the `buyer.tap`
 * event is the record, so the same tap read on the next tick (or after a restart) is skipped.
 * Taps from reps, unknown numbers and simulated leads are ignored.
 */
export async function detectBuyerTaps(now = new Date(), loadChats?: () => Promise<KippsChat[]>): Promise<number> {
  if (!loadChats) {
    if (!kipps.isConfigured() || !env.KIPPS_WHATSAPP_AGENT_ID) return 0;
    loadChats = () => kipps.recentChats();
  }
  const taps = buyerTapsInChats(await loadChats(), now);
  if (taps.length === 0) return 0;
  const reps = new Set((await prisma.rep.findMany({ select: { phone: true } })).map((r) => r.phone));
  let handled = 0;
  for (const t of taps) {
    if (reps.has(t.phone)) continue;
    try {
      const lead = await prisma.lead.findUnique({ where: { phone: t.phone } });
      if (!lead || lead.isSimulated) continue;
      const at = t.at.toISOString();
      const seen = await prisma.event.findFirst({
        where: { leadId: lead.id, type: "buyer.tap", AND: [{ payload: { path: ["tap"], equals: t.tap } }, { payload: { path: ["at"], equals: at } }] },
        select: { id: true },
      });
      if (seen) continue;
      const record = await prisma.event.create({ data: { leadId: lead.id, type: "buyer.tap", payload: { tap: t.tap, at } } });
      const fresh =
        !lead.lastInboundAt || lead.lastInboundAt < t.at ? await prisma.lead.update({ where: { id: lead.id }, data: { lastInboundAt: t.at } }) : lead;
      try {
        await handleTap(fresh, t.tap, t.at);
      } catch (err) {
        // Forget the tap, so the next tick tries again: a DB hiccup must not lose "Pahunch gaya".
        await prisma.event.delete({ where: { id: record.id } }).catch(() => undefined);
        throw err;
      }
      handled++;
      logger.info({ leadId: lead.id, tap: t.tap, at }, "buyer tap handled");
    } catch (err) {
      logger.warn({ err, phone: `…${t.phone.slice(-4)}`, tap: t.tap }, "buyer tap failed");
    }
  }
  return handled;
}
