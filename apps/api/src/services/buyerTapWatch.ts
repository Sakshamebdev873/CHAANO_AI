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
  // A STOP they took back with a later START is over: read after the START was handled, it would close the lead again.
  return out
    .filter((t) => t.tap !== "stop" || !out.some((o) => o.phone === t.phone && o.tap === "start" && o.at > t.at))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;

/**
 * The email a buyer typed for the calendar invite, kept as a `buyer.email` event. Riya otherwise remembers it
 * herself, and on 18 Dec she used one from an old chat: the invite went to the wrong person and the old one stayed.
 */
async function noteBuyerEmails(chats: readonly KippsChat[], now: Date): Promise<void> {
  for (const chat of chats) {
    const phone = normalizePhone(chat.phone);
    const last = chat.messages
      .filter((m) => m.role === "user" && now.getTime() - m.at.getTime() <= BUYER_TAP_MAX_AGE_MS && EMAIL.test(String(m.content ?? "")))
      .reduce<{ at: Date; content: unknown } | null>((a, m) => (!a || m.at > a.at ? m : a), null);
    if (!phone.ok || !last) continue;
    const email = EMAIL.exec(String(last.content))![0].toLowerCase();
    const lead = await prisma.lead.findUnique({ where: { phone: phone.e164 }, select: { id: true, isSimulated: true } });
    if (!lead || lead.isSimulated || (await latestBuyerEmail(lead.id)) === email) continue;
    await prisma.event.create({ data: { leadId: lead.id, type: "buyer.email", payload: { email, at: last.at.toISOString() } } });
  }
}

/** What Kipps sends in Riya's place when her LLM call fails (bad key, quota): the buyer got no answer. */
export const AGENT_ERROR_TEXT = /couldn['’]t process your request due to a technical error/i;

/**
 * Riya's failed replies, one `riya.error` event per reply on the lead's timeline. On 22 Dec Kipps' own key ran out
 * of quota and every buyer got that line for 20 minutes while nothing here noticed. The dashboard now shows it.
 */
export async function noteAgentErrors(chats: readonly KippsChat[], now: Date): Promise<number> {
  let found = 0;
  for (const chat of chats) {
    const phone = normalizePhone(chat.phone);
    if (!phone.ok) continue;
    const failed = chat.messages.filter((m) => m.role === "assistant" && now.getTime() - m.at.getTime() <= BUYER_TAP_MAX_AGE_MS && AGENT_ERROR_TEXT.test(String(m.content ?? "")));
    if (failed.length === 0) continue;
    const lead = await prisma.lead.findUnique({ where: { phone: phone.e164 }, select: { id: true, isSimulated: true } });
    if (!lead || lead.isSimulated) continue;
    for (const m of failed) {
      const at = m.at.toISOString();
      if (await prisma.event.findFirst({ where: { leadId: lead.id, type: "riya.error", payload: { path: ["at"], equals: at } }, select: { id: true } })) continue;
      await prisma.event.create({ data: { leadId: lead.id, type: "riya.error", payload: { at } } });
      logger.error({ leadId: lead.id, at }, "Riya answered a buyer with Kipps' error message: check the agent's LLM key and quota");
      found++;
    }
  }
  return found;
}

/** The email the buyer gave last, if any. */
export async function latestBuyerEmail(leadId: string): Promise<string | undefined> {
  const e = await prisma.event.findFirst({ where: { leadId, type: "buyer.email" }, orderBy: { createdAt: "desc" }, select: { payload: true } });
  return (e?.payload as { email?: string } | null)?.email;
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
  const chats = await loadChats();
  await noteBuyerEmails(chats, now).catch((err: unknown) => logger.warn({ err }, "reading buyer emails failed"));
  await noteAgentErrors(chats, now).catch((err: unknown) => logger.warn({ err }, "reading Riya's errors failed"));
  const taps = buyerTapsInChats(chats, now);
  if (taps.length === 0) return 0;
  const reps = new Set((await prisma.rep.findMany({ select: { phone: true } })).map((r) => r.phone));
  let handled = 0;
  for (const t of taps) {
    if (reps.has(t.phone)) continue;
    try {
      const lead = await prisma.lead.findUnique({ where: { phone: t.phone } });
      // A tap from before this lead existed belongs to an old chat with the same number (22 Dec: an old
      // "call me" rang the buyer as soon as a new enquiry was saved).
      if (!lead || lead.isSimulated || t.at < lead.createdAt) continue;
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
