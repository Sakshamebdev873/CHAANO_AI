import { createHmac, timingSafeEqual } from "node:crypto";
import type { Escalation, Lead, Rep } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { insecureLocal } from "../middleware/auth.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { startNoReplyCall } from "./followUpService.js";
import { getEscalationMinutes } from "./workspaceSettings.js";

/**
 * Escalation monitor (#15). A HOT lead gets an Escalation row for the primary rep with a due time.
 * The rep taps "Call kar liya ✅" (WhatsApp → Kipps rep_ack function, or the web ack link).
 * If nobody acks by dueAt, the worker marks it ESCALATED and opens one for the backup rep.
 * Timers live in the DB (dueAt), never in setTimeout, so a restart loses nothing.
 */

/** The backup window: the dashboard's stored value, else env ESCALATION_MINUTES. Only new escalations read it. */
const windowMs = async () => (await getEscalationMinutes()) * 60_000;

function ackSecret(): string {
  const secret = env.SERVER_SECRET ?? env.HOOK_SECRET;
  if (secret) return secret;
  // A fixed key would let anyone forge ack links, so only the explicit local-dev switch gets one.
  if (!insecureLocal()) throw new Error("SERVER_SECRET is required to sign ack links");
  return "dev-only-ack-secret";
}

const sign = (escalationId: string) => createHmac("sha256", ackSecret()).update(`ack:${escalationId}`).digest("base64url").slice(0, 24);

/** "<id>.<sig>": goes in the rep's card as WEB_ORIGIN/ack/<token>. Not guessable, no DB column. */
export const ackToken = (escalationId: string) => `${escalationId}.${sign(escalationId)}`;

export function verifyAckToken(token: string): string | undefined {
  const [id, sig] = token.split(".");
  if (!id || !sig) return undefined;
  const want = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : undefined;
}

export const ackUrl = (escalationId: string) => `${env.WEB_ORIGIN.split(",")[0]?.trim()}/ack/${ackToken(escalationId)}`;

async function pickRep(backup: boolean): Promise<Rep | null> {
  return prisma.rep.findFirst({ where: { isBackup: backup }, orderBy: { name: "asc" } });
}

/**
 * Send the hot-buyer card to a rep. Needs the WhatsApp agent and an approved card template;
 * until then the card is written to the Event log (the dashboard shows it) and nothing is sent.
 */
async function sendCard(esc: Escalation & { rep: Rep; lead: Lead }, whyOverride?: string): Promise<void> {
  const { lead, rep } = esc;
  const card = {
    to: rep.name,
    lead: lead.firstName ?? "Buyer",
    phone: lead.phone,
    why: whyOverride ?? lead.whyHot ?? `Score ${lead.leadScore ?? "?"}`,
    visit: lead.visitSlotText ?? "not booked yet",
    call: `tel:${lead.phone}`,
    ack: ackUrl(esc.id),
  };
  if (!env.KIPPS_WHATSAPP_AGENT_ID || !env.KIPPS_REP_CARD_TEMPLATE) {
    await prisma.event.create({ data: { leadId: lead.id, type: "card.logged", payload: { reason: "whatsapp_not_configured", escalationId: esc.id, card } } });
    return;
  }
  try {
    const { messageId } = await kipps.sendTemplate({
      to: rep.phone,
      templateName: env.KIPPS_REP_CARD_TEMPLATE,
      bodyParams: [card.lead, card.phone, card.why, card.visit, card.ack],
    });
    await prisma.event.create({ data: { leadId: lead.id, type: "card.sent", payload: { escalationId: esc.id, card, messageId, sentTo: rep.phone } } });
  } catch (err) {
    const detail =
      err instanceof KippsError
        ? { message: err.message, status: err.status ?? null, body: err.body != null ? JSON.stringify(err.body).slice(0, 500) : null }
        : { message: String(err) };
    logger.error({ leadId: lead.id, ...detail }, "rep card failed");
    await prisma.event.create({ data: { leadId: lead.id, type: "card.failed", payload: { escalationId: esc.id, ...detail } } });
  }
}

/** True for the unique-index error: here, the lead already has a PENDING escalation. */
const isUniqueViolation = (err: unknown) =>
  typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002";

/** Create an escalation, or null when the lead already has a PENDING one (one per lead, enforced by the DB). */
async function createOnce(args: {
  data: { leadId: string; repId: string; dueAt: Date };
  include: { rep: true; lead: true };
}): Promise<(Escalation & { rep: Rep; lead: Lead }) | null> {
  try {
    return await prisma.escalation.create(args);
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
}

/**
 * Open an escalation for a HOT lead, once. A lead that already has an open (PENDING) or ACKED one
 * keeps it, so a second qualification save does not send a second card.
 */
export async function openEscalation(leadId: string, opts: { why?: string } = {}): Promise<Escalation | null> {
  const open = await prisma.escalation.findFirst({ where: { leadId, status: { in: ["PENDING", "ACKED"] } } });
  if (open) return open;

  const rep = (await pickRep(false)) ?? (await pickRep(true));
  if (!rep) {
    await prisma.event.create({ data: { leadId, type: "escalation.no_rep", payload: { hint: "run `pnpm --filter @chhaano/api seed` with REP_PHONE set" } } });
    return null;
  }
  const dueAt = new Date(Date.now() + (await windowMs()));
  const esc = await createOnce({ data: { leadId, repId: rep.id, dueAt }, include: { rep: true, lead: true } });
  // Another save or handoff opened one between our check and our insert: theirs sends the card.
  if (!esc) return prisma.escalation.findFirst({ where: { leadId, status: { in: ["PENDING", "ACKED"] } } });
  await prisma.event.create({ data: { leadId, type: "escalation.opened", payload: { escalationId: esc.id, rep: rep.name, dueAt: esc.dueAt.toISOString() } } });
  await sendCard(esc, opts.why);
  return esc;
}

export const HANDOFF_REASONS = ["asked_human", "angry", "negotiation", "other"] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

const HANDOFF_TEXT: Record<HandoffReason, string> = {
  asked_human: "Buyer asked for a person",
  angry: "Buyer is upset",
  negotiation: "Buyer wants to negotiate price",
  other: "Agent handed the chat over",
};

/** Map whatever the agent sent ("talk to human", "gussa", "discount") to one of our reasons. */
export function handoffReason(raw: string | undefined): HandoffReason {
  const r = (raw ?? "").toLowerCase();
  if ((HANDOFF_REASONS as readonly string[]).includes(r)) return r as HandoffReason;
  if (/negotia|discount|price|rate|kam\b|deal|payment|offer/.test(r)) return "negotiation";
  if (/angry|upset|gussa|abus|complain|rude|frustrat/.test(r)) return "angry";
  if (/human|person|insaan|agent|call|baat|real|someone|builder/.test(r)) return "asked_human";
  return "other";
}

/**
 * The WhatsApp agent handed the chat to a human (Kipps "Assign to Human Agent"): the buyer asked for a
 * person, got upset, or wants to negotiate. We log it on the timeline and give the rep a card that says
 * why, with the same ack timer as a HOT lead. A lead that already has an open escalation keeps it (its rep
 * already has a card); an opted-out lead gets no card.
 */
export async function handOffToHuman(
  leadId: string,
  reason: HandoffReason,
  note?: string,
  /** agent_function: the notify_handoff hook; agent_line: Express spotted Riya's handoff line (handoffWatch). */
  source: "agent_function" | "agent_line" = "agent_function",
): Promise<{ escalationId: string | null }> {
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
  await prisma.event.create({ data: { leadId, type: "human.handoff", payload: { reason, note: note ?? null, source } } });
  if (lead.stage === "OPTOUT") return { escalationId: null };
  const why = [HANDOFF_TEXT[reason], note].filter(Boolean).join(": ").slice(0, 200);
  const esc = await openEscalation(leadId, { why });
  return { escalationId: esc?.id ?? null };
}

export type AckResult = { ok: true; escalationId: string; leadId: string; already: boolean } | { ok: false; error: "not_found" };

/** The rep called the buyer. Closes this escalation and any still-open one for the same lead. */
export async function ackEscalation(escalationId: string, via: "whatsapp" | "web"): Promise<AckResult> {
  const esc = await prisma.escalation.findUnique({ where: { id: escalationId } });
  if (!esc) return { ok: false, error: "not_found" };
  if (esc.status === "ACKED") return { ok: true, escalationId: esc.id, leadId: esc.leadId, already: true };

  const now = new Date();
  await prisma.$transaction([
    prisma.escalation.update({ where: { id: esc.id }, data: { status: "ACKED", ackedAt: now } }),
    prisma.escalation.updateMany({ where: { leadId: esc.leadId, status: "PENDING", id: { not: esc.id } }, data: { status: "ACKED", ackedAt: now } }),
    prisma.event.create({
      data: { leadId: esc.leadId, type: "escalation.acked", payload: { escalationId: esc.id, via, afterTimeout: esc.status === "ESCALATED" } },
    }),
  ]);
  return { ok: true, escalationId: esc.id, leadId: esc.leadId, already: false };
}

/** WhatsApp ack: the rep's phone, and the lead's phone when the card's button carries it. */
export async function ackByPhones(repPhone: string, leadPhone?: string): Promise<AckResult> {
  const rep = await prisma.rep.findUnique({ where: { phone: repPhone } });
  if (!rep) return { ok: false, error: "not_found" };
  const esc = await prisma.escalation.findFirst({
    where: { repId: rep.id, status: { in: ["PENDING", "ESCALATED"] }, ...(leadPhone ? { lead: { phone: leadPhone } } : {}) },
    orderBy: { createdAt: "desc" },
  });
  if (!esc) return { ok: false, error: "not_found" };
  return ackEscalation(esc.id, "whatsapp");
}

/**
 * Worker tick: every PENDING escalation past dueAt becomes ESCALATED, and the backup rep gets the card.
 * The status flip is a conditional updateMany, so two workers (or two ticks) never send the card twice.
 * A backup rep's own escalation that runs out just stays ESCALATED: the chain stops there.
 */
/** Within this window a lead gets one "no rep called" voice call, so the backup's timeout does not call again. */
const NO_ACK_CALL_WINDOW_MS = 2 * 60 * 60 * 1000;

/**
 * No rep tapped "Call kar liya" in time: the Kipps voicebot calls the buyer, so they are not left waiting.
 * Once per lead per window; every outcome (started, failed, voicebot not set) lands on the timeline.
 * A failure here never stops the card moving to the backup rep.
 */
async function callBuyerAfterNoAck(leadId: string, now: Date): Promise<void> {
  try {
    const already = await prisma.event.findFirst({
      where: {
        leadId,
        type: { in: ["call.started", "call.failed", "call.logged"] },
        createdAt: { gte: new Date(now.getTime() - NO_ACK_CALL_WINDOW_MS) },
        payload: { path: ["via"], equals: "rep_no_ack" },
      },
      select: { id: true },
    });
    if (already) return;
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) return;
    const call = await startNoReplyCall(lead, "rep_no_ack");
    logger.info({ leadId, outcome: call.outcome }, "no rep acked in time: voice call to the buyer");
  } catch (err) {
    logger.error({ err, leadId }, "voice call after no rep ack failed");
  }
}

export async function escalateDue(now = new Date()): Promise<number> {
  const due = await prisma.escalation.findMany({ where: { status: "PENDING", dueAt: { lt: now } }, include: { rep: true }, take: 50 });
  let moved = 0;
  for (const esc of due) {
    const claimed = await prisma.escalation.updateMany({ where: { id: esc.id, status: "PENDING" }, data: { status: "ESCALATED" } });
    if (claimed.count === 0) continue;
    moved++;
    await prisma.event.create({ data: { leadId: esc.leadId, type: "escalation.timeout", payload: { escalationId: esc.id, rep: esc.rep.name } } });
    await callBuyerAfterNoAck(esc.leadId, now);

    const backup = esc.rep.isBackup ? null : await pickRep(true);
    if (!backup || backup.id === esc.repId) continue;
    const next = await createOnce({
      data: { leadId: esc.leadId, repId: backup.id, dueAt: new Date(now.getTime() + (await windowMs())) },
      include: { rep: true, lead: true },
    });
    // A new save or handoff already opened a fresh escalation for this lead; its rep has the card.
    if (!next) continue;
    await prisma.event.create({ data: { leadId: esc.leadId, type: "escalation.backup", payload: { escalationId: next.id, rep: backup.name } } });
    await sendCard(next);
  }
  return moved;
}
