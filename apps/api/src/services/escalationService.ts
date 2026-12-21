import { createHmac, timingSafeEqual } from "node:crypto";
import { type BriefLead, repBrief } from "@chhaano/shared";
import type { Escalation, Lead, Rep } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { insecureLocal } from "../middleware/auth.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { callHeldUntil, holdNoAckCall, offerCall } from "./followUpService.js";
import { getEscalationMinutes } from "./workspaceSettings.js";

/**
 * Escalation monitor (#15). A HOT lead gets an Escalation row for the primary rep with a due time.
 * The rep taps "Call kar liya ✅" (WhatsApp → Kipps rep_ack function, or the web ack link).
 * If nobody acks by dueAt, the worker marks it ESCALATED and opens one for the backup rep.
 * Timers live in the DB (dueAt), never in setTimeout, so a restart loses nothing.
 */

/** The backup window: the dashboard's stored value, else env ESCALATION_MINUTES. Only new escalations read it. */
const windowMs = async () => (await getEscalationMinutes()) * 60_000;

/** The HMAC key for signed links (rep ack, family page). */
export function ackSecret(): string {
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

/** The newest question the agent could not answer for this lead (`qual.open_question`), if any. */
export async function latestOpenQuestion(leadId: string): Promise<string | undefined> {
  const e = await prisma.event.findFirst({ where: { leadId, type: "qual.open_question" }, orderBy: { createdAt: "desc" }, select: { payload: true } });
  const question = (e?.payload as { question?: unknown } | null | undefined)?.question;
  return typeof question === "string" && question.trim() ? question.trim() : undefined;
}

/**
 * The card's "why" line with the buyer's open question after it, so the rep can answer it on the call.
 * Same template variable, no new one: the approved template keeps its 5 variables. WhatsApp refuses
 * newlines in a variable, so it stays one line, and the question is cut to keep the line short.
 */
export function withQuestion(why: string, question: string | undefined): string {
  if (!question) return why;
  const q = question.replace(/\s+/g, " ").trim();
  return `${why} · Asked: ${q.length > 120 ? `${q.slice(0, 119)}…` : q}`;
}

/**
 * The card's "why" line plus the 30-second brief (budget, BHK, timeline, loan, objection, open question), so
 * the rep does not call blind. Still the one template variable, one line, under Meta's 900-char limit.
 */
export function cardWhy(why: string, lead: BriefLead, question: string | undefined): string {
  const brief = repBrief(lead, question);
  return (brief ? `${why} · ${brief}` : why).slice(0, 880);
}

/**
 * Send the hot-buyer card to a rep. Needs the WhatsApp agent and an approved card template;
 * until then the card is written to the Event log (the dashboard shows it) and nothing is sent.
 */
async function sendCard(esc: Escalation & { rep: Rep; lead: Lead }, whyOverride?: string): Promise<void> {
  const { lead, rep } = esc;
  const question = await latestOpenQuestion(lead.id);
  const card = {
    to: rep.name,
    lead: lead.firstName ?? "Buyer",
    phone: lead.phone,
    why: cardWhy(whyOverride ?? lead.whyHot ?? `Score ${lead.leadScore ?? "?"}`, lead, question),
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
    await cardNotReceived(esc.id, detail.message);
  }
}

/**
 * The rep never got this escalation's card (the send failed, or Meta dropped it later): bring its timeout
 * forward to CARD_FAILED_BACKUP_MINUTES from now, so the backup rep's card and the call to the buyer don't
 * wait out the full window for a rep who doesn't know. Only a PENDING escalation due later than that moves.
 */
export async function cardNotReceived(escalationId: string, why: string, now = new Date()): Promise<boolean> {
  const dueAt = new Date(now.getTime() + env.CARD_FAILED_BACKUP_MINUTES * 60_000);
  const esc = await prisma.escalation.findUnique({ where: { id: escalationId }, select: { leadId: true } });
  if (!esc) return false;
  const moved = await prisma.escalation.updateMany({ where: { id: escalationId, status: "PENDING", dueAt: { gt: dueAt } }, data: { dueAt } });
  if (moved.count === 0) return false;
  await prisma.event.create({
    data: { leadId: esc.leadId, type: "escalation.fast_tracked", payload: { escalationId, why: why.slice(0, 200), dueAt: dueAt.toISOString() } },
  });
  logger.warn({ leadId: esc.leadId, escalationId, dueAt: dueAt.toISOString() }, "rep card not received: backup step brought forward");
  return true;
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

/** After a card nobody acted on, a save with nothing new (a price question) does not send another for this long. */
const RECARD_QUIET_MS = 6 * 60 * 60 * 1000;

/**
 * Open an escalation for a HOT lead, once. A lead that already has an open (PENDING) or ACKED one
 * keeps it, so a second qualification save does not send a second card. routine: this save brings no news for
 * the rep, so a card that timed out recently is enough (it still waits in the queue).
 * news: a handoff, or a visit booked or moved. A call the rep made before it does not cover it: on 20 Dec a buyer
 * called on 18 Dec was handed off twice and moved their visit, and no rep heard of it.
 * visitChanged: this save booked or moved the visit, so a card still waiting for a call names the wrong time.
 */
export async function openEscalation(leadId: string, opts: { why?: string; afterAck?: boolean; news?: boolean; routine?: boolean; visitChanged?: boolean } = {}): Promise<Escalation | null> {
  // afterAck: a new reason to call (post-visit feedback) after the rep already called once.
  const open = await prisma.escalation.findFirst({ where: { leadId, status: { in: opts.afterAck || opts.news ? ["PENDING"] : ["PENDING", "ACKED"] } } });
  if (open) {
    // The rep already has a card for this buyer, but not this news (visit feedback and why, a new visit time): send it on the same one.
    if (opts.afterAck || (opts.visitChanged && open.status === "PENDING")) await sendCard(await prisma.escalation.findUniqueOrThrow({ where: { id: open.id }, include: { rep: true, lead: true } }), opts.why);
    return open;
  }
  if (opts.routine) {
    const recent = await prisma.escalation.findFirst({ where: { leadId, status: "ESCALATED", createdAt: { gte: new Date(Date.now() - RECARD_QUIET_MS) } }, orderBy: { createdAt: "desc" } });
    if (recent) return recent;
  }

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

/**
 * The buyer tapped "Pahunch gaya": tell the rep now (buyer_arrived template), with the brief, so they meet
 * the buyer at the gate. Goes to the rep on the lead's latest escalation, else the primary rep. Template
 * unset = logged on the timeline (`arrived.logged`).
 */
export async function sendArrivedNotice(lead: Lead): Promise<void> {
  const latest = await prisma.escalation.findFirst({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" }, include: { rep: true } });
  const rep = latest?.rep ?? (await pickRep(false)) ?? (await pickRep(true));
  const question = await latestOpenQuestion(lead.id);
  const brief = repBrief(lead, question) || "no details yet";
  const params = [`${lead.firstName ?? "Buyer"} …${lead.phone.slice(-4)}`, lead.visitSlot ? arrivalTime(lead.visitSlot) : (lead.visitSlotText ?? "today"), brief];
  if (!rep || !env.KIPPS_WHATSAPP_AGENT_ID || !env.KIPPS_REP_ARRIVED_TEMPLATE || !kipps.isConfigured()) {
    await prisma.event.create({ data: { leadId: lead.id, type: "arrived.logged", payload: { rep: rep?.name ?? null, params, reason: rep ? "template_not_configured" : "no_rep" } } });
    return;
  }
  try {
    const { messageId } = await kipps.sendTemplate({ to: rep.phone, templateName: env.KIPPS_REP_ARRIVED_TEMPLATE, bodyParams: params });
    await prisma.event.create({ data: { leadId: lead.id, type: "arrived.sent", payload: { rep: rep.name, params, messageId, sentTo: rep.phone } } });
  } catch (err) {
    const message = err instanceof KippsError ? err.message : String(err);
    logger.error({ leadId: lead.id, message }, "buyer_arrived to rep failed");
    await prisma.event.create({ data: { leadId: lead.id, type: "arrived.failed", payload: { rep: rep.name, message } } });
  }
}

const arrivalFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const arrivalTime = (d: Date) => arrivalFmt.format(d).toUpperCase();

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
 * why, with the same ack timer as a HOT lead. A lead whose card still waits for a call keeps it (its rep
 * already has a card); an opted-out lead gets no card.
 */
export async function handOffToHuman(
  leadId: string,
  reason: HandoffReason,
  note?: string,
  /**
   * agent_function: the notify_handoff hook; agent_line: Express spotted Riya's handoff line; buyer_words: the
   * buyer asked for a person and Riya didn't hand over (both in handoffWatch).
   */
  source: "agent_function" | "agent_line" | "buyer_words" = "agent_function",
): Promise<{ escalationId: string | null }> {
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
  await prisma.event.create({ data: { leadId, type: "human.handoff", payload: { reason, note: note ?? null, source } } });
  if (lead.stage === "OPTOUT") return { escalationId: null };
  const why = [HANDOFF_TEXT[reason], note].filter(Boolean).join(": ").slice(0, 200);
  const esc = await openEscalation(leadId, { why, news: true });
  return { escalationId: esc?.id ?? null };
}

export type AckResult =
  | { ok: true; escalationId: string; leadId: string; already: boolean }
  | { ok: false; error: "not_found" }
  /** The rep has more than one open card and the ack didn't say which buyer: ask, don't guess. */
  | { ok: false; error: "which_lead"; leads: { name: string; phoneEnd: string }[] };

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

/**
 * Who still waits on a call: one row per buyer, the newest. An escalation that moved to the backup stays ESCALATED,
 * so the same buyer had two rows, and the first one outlived the call. Buyers who said STOP or turned out junk
 * are not in the queue: nobody may call them.
 */
export async function waitingEscalations(repId?: string) {
  const rows = await prisma.escalation.findMany({
    where: { status: { in: ["PENDING", "ESCALATED"] }, lead: { stage: { notIn: ["OPTOUT", "JUNK"] } }, ...(repId ? { repId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: {
      rep: { select: { name: true, isBackup: true } },
      lead: { select: { id: true, firstName: true, phone: true, leadScore: true, whyHot: true, escalations: { where: { status: "ACKED" }, orderBy: { ackedAt: "desc" }, take: 1, select: { ackedAt: true } } } },
    },
  });
  const seen = new Set<string>();
  return rows.flatMap(({ lead: { escalations, ...lead }, ...row }) => {
    const acked = escalations[0]?.ackedAt;
    if (seen.has(row.leadId) || (acked && acked >= row.createdAt)) return [];
    seen.add(row.leadId);
    return [{ ...row, lead }];
  });
}

/**
 * WhatsApp ack: the rep's phone, and the lead's phone when the card's button carries it. `leadPhone` is a full
 * E.164 number or just its last digits (4+), which is what the rep sees when asked "which buyer?".
 */
export async function ackByPhones(repPhone: string, leadPhone?: string): Promise<AckResult> {
  const rep = await prisma.rep.findUnique({ where: { phone: repPhone } });
  if (!rep) return { ok: false, error: "not_found" };
  const open = await prisma.escalation.findMany({
    where: {
      repId: rep.id,
      status: { in: ["PENDING", "ESCALATED"] },
      ...(leadPhone ? { lead: { phone: leadPhone.startsWith("+") ? leadPhone : { endsWith: leadPhone } } } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: { lead: { select: { id: true, firstName: true, phone: true } } },
    take: 20,
  });
  if (open.length === 0) return { ok: false, error: "not_found" };
  // Several buyers match (no lead phone, or last digits that fit two): acking the newest could close the wrong card.
  let leads = new Map(open.map((e) => [e.lead.id, e.lead]));
  if (leads.size > 1) {
    // Buyers someone has called since don't count: only those still waiting can be the one meant.
    const waiting = new Set((await waitingEscalations(rep.id)).map((e) => e.leadId));
    const still = new Map([...leads].filter(([id]) => waiting.has(id)));
    if (still.size > 0) leads = still;
  }
  if (leads.size > 1) {
    return {
      ok: false,
      error: "which_lead",
      leads: [...leads.values()].map((l) => ({ name: l.firstName ?? "Buyer", phoneEnd: l.phone.slice(-4) })),
    };
  }
  return ackEscalation(open.find((e) => leads.has(e.lead.id))!.id, "whatsapp");
}

/**
 * Worker tick: every PENDING escalation past dueAt becomes ESCALATED, and the backup rep gets the card.
 * The status flip is a conditional updateMany, so two workers (or two ticks) never send the card twice.
 * A backup rep's own escalation that runs out just stays ESCALATED: the chain stops there.
 */
/** Within this window a lead gets one "no rep called" call offer, so the backup's timeout does not send another. */
const NO_ACK_CALL_WINDOW_MS = 2 * 60 * 60 * 1000;

/**
 * No rep tapped "Call kar liya" in time: the buyer is asked whether they want a call now (call_offer), so
 * they are not left waiting. The AI calls only if they tap "Haan, call karo" (TRAI: no unrequested AI calls).
 * At night the offer waits for the morning. Once per lead per window; a failure here never stops the card
 * moving to the backup rep.
 */
async function callBuyerAfterNoAck(leadId: string, now: Date): Promise<void> {
  try {
    const already = await prisma.event.findFirst({
      where: {
        leadId,
        createdAt: { gte: new Date(now.getTime() - NO_ACK_CALL_WINDOW_MS) },
        // Offered already, or the AI has just spoken to them: don't ask "shall we call you?" again.
        OR: [{ type: { in: ["call.offered", "call.deferred"] }, payload: { path: ["via"], equals: "rep_no_ack" } }, { type: "call.started" }],
      },
      select: { id: true },
    });
    if (already) return;
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) return;
    if (lead.stage === "OPTOUT" || lead.stage === "JUNK") return;
    const until = callHeldUntil(now);
    if (until) {
      await holdNoAckCall(lead.id, until);
      await prisma.event.create({ data: { leadId, type: "call.deferred", payload: { via: "rep_no_ack", until: until.toISOString() } } });
      return;
    }
    const outcome = await offerCall(lead, "rep_no_ack");
    logger.info({ leadId, outcome }, "no rep acked in time: call offered to the buyer");
  } catch (err) {
    logger.error({ err, leadId }, "voice call after no rep ack failed");
  }
}

export async function escalateDue(now = new Date()): Promise<number> {
  const due = await prisma.escalation.findMany({ where: { status: "PENDING", dueAt: { lt: now } }, include: { rep: true }, take: 50 });
  const backup = await pickRep(true);
  const dueMs = await windowMs();
  let moved = 0;
  for (const esc of due) {
    let step: Awaited<ReturnType<typeof timeOut>>;
    try {
      step = await timeOut(esc, esc.rep.isBackup ? null : backup, new Date(now.getTime() + dueMs));
    } catch (err) {
      // The lead got a fresh PENDING escalation between our check and our insert: retry next tick.
      if (isUniqueViolation(err)) continue;
      throw err;
    }
    if (!step) continue;
    moved++;
    await prisma.event.create({ data: { leadId: esc.leadId, type: "escalation.timeout", payload: { escalationId: esc.id, rep: esc.rep.name, ...(step.skip ? { backupSkipped: step.skip } : {}) } } });
    // Acked meanwhile or opted out: the buyer is handled (or wants nothing), so no call and no backup card.
    if (step.skip === "acked" || step.skip === "closed") continue;
    await callBuyerAfterNoAck(esc.leadId, now);
    if (!step.next) continue;
    await prisma.event.create({ data: { leadId: esc.leadId, type: "escalation.backup", payload: { escalationId: step.next.id, rep: step.next.rep.name } } });
    await sendCard(step.next);
  }
  return moved;
}

/**
 * One transaction: mark this escalation ESCALATED and, when the backup rep should get the card, open theirs.
 * A crash can no longer leave a timed-out escalation with no backup. Null when another tick claimed it first.
 * Skips the backup when the lead was acked since this escalation opened, has opted out or gone junk, or
 * already has another PENDING escalation (a newer save or handoff opened one).
 */
async function timeOut(
  esc: Escalation,
  backup: Rep | null,
  dueAt: Date,
): Promise<{ next: (Escalation & { rep: Rep; lead: Lead }) | null; skip?: "acked" | "closed" | "open" | "no_backup" } | null> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.escalation.updateMany({ where: { id: esc.id, status: "PENDING" }, data: { status: "ESCALATED" } });
    if (claimed.count === 0) return null;
    const lead = await tx.lead.findUnique({ where: { id: esc.leadId }, select: { stage: true } });
    if (!lead || lead.stage === "OPTOUT" || lead.stage === "JUNK") return { next: null, skip: "closed" as const };
    const acked = await tx.escalation.findFirst({ where: { leadId: esc.leadId, status: "ACKED", ackedAt: { gte: esc.createdAt } }, select: { id: true } });
    if (acked) return { next: null, skip: "acked" as const };
    if (!backup || backup.id === esc.repId) return { next: null, skip: "no_backup" as const };
    const open = await tx.escalation.findFirst({ where: { leadId: esc.leadId, status: "PENDING" }, select: { id: true } });
    if (open) return { next: null, skip: "open" as const };
    const next = await tx.escalation.create({ data: { leadId: esc.leadId, repId: backup.id, dueAt }, include: { rep: true, lead: true } });
    return { next };
  });
}
