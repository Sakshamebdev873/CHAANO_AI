import type { Prisma } from "../generated/prisma/client.js";
import { type KippsMessageStatus, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { cardNotReceived } from "./escalationService.js";

/**
 * Kipps answers a template send with "sent" as soon as Meta accepts it. Whether it reached the phone
 * comes later (Meta webhook → Kipps). This check reads that status back for recent template.sent /
 * card.sent events and writes <prefix>.delivered or <prefix>.undelivered on the lead's timeline, so the
 * dashboard never shows a message as done when Meta dropped it (e.g. 131042, no payment method).
 */

/** Kipps returns only a conversation's last 10 messages: older sends would not be found anyway. */
const WATCH_MINUTES = 30;
const WATCHED = ["template.sent", "card.sent"];

export type Verdict = "delivered" | "failed" | null;

/** delivered / read → delivered; delivery_failed / failed → failed; sent, pending, unknown → not final yet. */
export function verdict(status: string): Verdict {
  const s = status.toLowerCase();
  if (s === "delivered" || s === "read") return "delivered";
  if (s.includes("fail")) return "failed";
  return null;
}

/** "Meta 131042: Business eligibility payment issue" */
export function failureText(error: KippsMessageStatus["error"]): string {
  if (!error) return "Meta did not deliver it";
  return `Meta ${error.code ?? "?"}: ${error.title || "not delivered"}`;
}

type Payload = Record<string, unknown> & { messageId?: string; sentTo?: string; delivery?: string; kind?: string; escalationId?: string };

/** Worker tick. Returns how many sends got a final verdict. */
export async function checkDeliveries(now = new Date()): Promise<number> {
  if (!kipps.isConfigured()) return 0;
  const events = await prisma.event.findMany({
    where: { type: { in: WATCHED }, createdAt: { gte: new Date(now.getTime() - WATCH_MINUTES * 60_000) } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const open = events.filter((e) => {
    const p = e.payload as Payload;
    return typeof p.messageId === "string" && typeof p.sentTo === "string" && !p.delivery;
  });
  if (open.length === 0) return 0;

  // One Kipps read per phone, however many messages went to it.
  const byPhone = new Map<string, typeof open>();
  for (const e of open) {
    const to = (e.payload as Payload).sentTo!;
    byPhone.set(to, [...(byPhone.get(to) ?? []), e]);
  }

  let settled = 0;
  for (const [phone, list] of byPhone) {
    let messages: KippsMessageStatus[];
    try {
      messages = await kipps.recentMessages(phone);
    } catch (err) {
      logger.warn({ err: String(err) }, "delivery check: Kipps read failed");
      continue;
    }
    for (const e of list) {
      const p = e.payload as Payload;
      const msg = messages.find((m) => m.messageId === p.messageId);
      const v = msg ? verdict(msg.status) : null;
      if (!msg || !v) continue;

      const prefix = e.type.split(".")[0]; // template | card
      const why = v === "failed" ? failureText(msg.error) : null;
      await prisma.event.update({ where: { id: e.id }, data: { payload: { ...p, delivery: v, deliveryStatus: msg.status } as Prisma.InputJsonValue } });
      await prisma.event.create({
        data: {
          leadId: e.leadId,
          type: v === "delivered" ? `${prefix}.delivered` : `${prefix}.undelivered`,
          payload: {
            kind: p.kind ?? null,
            escalationId: p.escalationId ?? null,
            messageId: p.messageId!,
            status: msg.status,
            ...(why ? { message: why, code: msg.error?.code ?? null } : {}),
          },
        },
      });
      if (v === "failed") {
        logger.error({ leadId: e.leadId, type: e.type, kind: p.kind, why }, "WhatsApp message not delivered");
        // A planned follow-up that Meta dropped is FAILED, not SENT.
        if (e.leadId && (p.kind === "visit_reminder" || p.kind === "warm_nurture")) {
          await prisma.followUp.updateMany({ where: { leadId: e.leadId, kind: p.kind, status: "SENT" }, data: { status: "FAILED", error: why } });
        }
        // The rep never saw the card: don't make the buyer wait out the full window.
        if (e.type === "card.sent" && typeof p.escalationId === "string") await cardNotReceived(p.escalationId, why ?? "card not delivered", now);
      }
      settled++;
    }
  }
  return settled;
}
