import { normalizePhone } from "@chhaano/shared";
import { env } from "../env.js";
import { kipps, type KippsChat } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { ackEscalation } from "./escalationService.js";

/** Only a tap this recent counts, so a restart does not replay old taps. */
export const REP_TAP_MAX_AGE_MS = 2 * 60 * 60 * 1000;

/** The rep's quick-reply on the card: Kipps logs it as "Button: Call kar liya". Typed "call kar liya" counts too. */
export function isRepAckTap(content: unknown): boolean {
  return /^\s*(button:\s*)?call kar liya\b/i.test(String(content ?? ""));
}

export interface RepTap {
  phone: string;
  at: Date;
}

/** Every "Call kar liya" the reps sent within maxAgeMs, oldest first. */
export function repTapsInChats(chats: readonly KippsChat[], repPhones: ReadonlySet<string>, now: Date, maxAgeMs = REP_TAP_MAX_AGE_MS): RepTap[] {
  const out: RepTap[] = [];
  for (const chat of chats) {
    const phone = normalizePhone(chat.phone);
    if (!phone.ok || !repPhones.has(phone.e164)) continue;
    for (const m of chat.messages) {
      if (m.role !== "user" || !isRepAckTap(m.content)) continue;
      if (now.getTime() - m.at.getTime() > maxAgeMs) continue;
      out.push({ phone: phone.e164, at: m.at });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * The rep taps "Call kar liya" on the card. Riya answers "note kar liya" but Kipps often does not run her
 * rep_ack function, so the escalation would time out and the buyer would get the "nobody called" call anyway.
 * The worker reads the same recent chats it reads for handoffs and acks for her: the tap closes the rep's
 * newest open escalation opened before it. A tap is used once: any of the rep's escalations acked at or after
 * the tap (by this watcher, the rep_ack hook or the web link) means it is done.
 */
export async function detectRepAcks(now = new Date(), loadChats?: () => Promise<KippsChat[]>): Promise<number> {
  if (!loadChats) {
    if (!kipps.isConfigured() || !env.KIPPS_WHATSAPP_AGENT_ID) return 0;
    loadChats = () => kipps.recentChats();
  }
  const reps = await prisma.rep.findMany({ select: { id: true, phone: true } });
  if (reps.length === 0) return 0;
  const repByPhone = new Map(reps.map((r) => [r.phone, r.id]));
  const taps = repTapsInChats(await loadChats(), new Set(repByPhone.keys()), now);
  let acked = 0;
  for (const tap of taps) {
    const repId = repByPhone.get(tap.phone)!;
    try {
      const used = await prisma.escalation.findFirst({ where: { repId, ackedAt: { gte: tap.at } }, select: { id: true } });
      if (used) continue;
      const esc = await prisma.escalation.findFirst({
        where: { repId, status: { in: ["PENDING", "ESCALATED"] }, createdAt: { lte: tap.at } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!esc) continue;
      const result = await ackEscalation(esc.id, "whatsapp");
      if (result.ok && !result.already) {
        acked += 1;
        logger.info({ repPhone: `…${tap.phone.slice(-4)}`, at: tap.at.toISOString(), escalationId: esc.id }, "rep ack picked up from the card button");
      }
    } catch (err) {
      logger.warn({ err, repPhone: `…${tap.phone.slice(-4)}` }, "rep ack from the card button failed");
    }
  }
  return acked;
}
