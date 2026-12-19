import { createHmac, timingSafeEqual } from "node:crypto";
import { FAMILY_DECISION, parseDecisionMaker, qualificationPayloadSchema } from "@chhaano/shared";
import { env } from "../env.js";
import type { Stage, Tier } from "../generated/prisma/client.js";
import { track } from "../lib/background.js";
import { prisma } from "../lib/prisma.js";
import { ackSecret } from "./escalationService.js";
import { saveQualification } from "./qualificationService.js";

/**
 * Family loop ("Ghar walon ko bhejo"). When a buyer says the family decides, Riya sends them a message to
 * forward with a signed link to /f/<token>. A family member who picks a weekend slot there upgrades the
 * decision-maker signal (joint_absent → joint_present) and books the visit, through the same
 * saveQualification path the WhatsApp agent uses: tier, rep card, visit confirmation, Kipps sync.
 * We never message the family ourselves (no consent): the buyer forwards it.
 */

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "family:" keeps a family token from opening an ack link and the other way round.
const sign = (leadId: string) => createHmac("sha256", ackSecret()).update(`family:${leadId}`).digest("base64url").slice(0, 24);

/** "<leadId>.<sig>". Not guessable, no DB column. */
export const familyToken = (leadId: string) => `${leadId}.${sign(leadId)}`;

export function verifyFamilyToken(token: string): string | undefined {
  const [id, sig, extra] = token.split(".");
  if (!id || !sig || extra !== undefined) return undefined;
  const want = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : undefined;
}

/** The public family page link, or undefined when PUBLIC_API_ORIGIN is unset (feature off). */
export function familyUrl(leadId: string): string | undefined {
  const origin = env.PUBLIC_API_ORIGIN?.replace(/\/+$/, "");
  return origin ? `${origin}/f/${familyToken(leadId)}` : undefined;
}

/**
 * The two slots the family page offers: the next two weekend days after today, at 11am IST, written the way the
 * agent writes slots ("Sat 19 Dec, 11am") so parseVisitSlot reads them. On a Saturday: tomorrow and next Saturday.
 */
export function weekendSlots(now = new Date()): [string, string] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const toSat = (6 - ist.getUTCDay() + 7) % 7 || 7;
  const fmt = (d: Date, day: string) => `${day} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, 11am`;
  const sat = new Date(ist.getTime() + toSat * DAY_MS);
  if (toSat === 7) return [fmt(new Date(ist.getTime() + DAY_MS), "Sun"), fmt(sat, "Sat")];
  return [fmt(sat, "Sat"), fmt(new Date(sat.getTime() + DAY_MS), "Sun")];
}

/** The exact message Riya sends the buyer to forward. Facts match the Kipps knowledge base (15 Dec). */
export function familyMessage(url: string): string {
  return (
    `Bilkul! Ye message ghar walon ko forward kar dijiye 👇\n\n` +
    `🏠 ${env.PROJECT_NAME}, ${env.PROJECT_LOCALITY}: 2 BHK ₹72 lakh se, 3 BHK ₹98 lakh se. Possession ${env.PROJECT_POSSESSION}.\n` +
    `Photos, location aur weekend visit slot yahan: ${url}`
  );
}

export interface OfferInput {
  /** What the agent saved as decision_maker in this save. */
  decisionMakerText: string | undefined;
  /** This save's visit slot, if any. */
  visitSlot: string | undefined;
  tier: Tier;
  stage: Stage;
  leadDecisionMaker: string | null;
  alreadyOffered: boolean;
}

/**
 * Offer the family link only at the moment the buyer says someone else decides, once per lead, and never
 * to a junk or opted-out lead, one with a visit already booked, or one whose family has already answered.
 */
export function shouldOfferFamily(i: OfferInput): boolean {
  const dm = parseDecisionMaker(i.decisionMakerText);
  if (dm !== "joint_absent" && dm !== "someone_else") return false;
  if (i.tier === "JUNK" || i.stage === "OPTOUT" || i.stage === "JUNK" || i.stage === "VISIT_BOOKED") return false;
  if (i.visitSlot) return false;
  if (i.leadDecisionMaker === FAMILY_DECISION) return false;
  return !i.alreadyOffered;
}

/** For a save_qualification reply: the link and message to send, or undefined. Records the offer. */
export async function offerFamilyLink(
  leadId: string,
  input: Omit<OfferInput, "leadDecisionMaker" | "alreadyOffered">,
): Promise<{ url: string; message: string } | undefined> {
  const url = familyUrl(leadId);
  if (!url || parseDecisionMaker(input.decisionMakerText) === undefined) return undefined;
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { decisionMaker: true, events: { where: { type: "family.link_offered" }, select: { id: true }, take: 1 } },
  });
  if (!lead) return undefined;
  if (!shouldOfferFamily({ ...input, leadDecisionMaker: lead.decisionMaker, alreadyOffered: lead.events.length > 0 })) return undefined;
  await prisma.event.create({ data: { leadId, type: "family.link_offered", payload: { url, said: input.decisionMakerText ?? null } } });
  return { url, message: familyMessage(url) };
}

/** The page really opened (JS beacon; WhatsApp's link-preview bot runs no JS). One event per lead, with a count. */
export async function familyOpened(leadId: string, now = new Date()): Promise<void> {
  const seen = await prisma.event.findFirst({ where: { leadId, type: "family.opened" }, orderBy: { createdAt: "asc" } });
  if (seen) {
    const count = Number((seen.payload as { count?: number } | null)?.count ?? 1) + 1;
    await prisma.event.update({ where: { id: seen.id }, data: { payload: { count, lastAt: now.toISOString() } } });
    return;
  }
  const exists = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true } });
  if (exists) await prisma.event.create({ data: { leadId, type: "family.opened", payload: { count: 1, lastAt: now.toISOString() } } });
}

export type FamilyView =
  | { state: "closed" }
  | { state: "done"; firstName: string | null; slot: string | null }
  | { state: "join"; firstName: string | null; slot: string }
  | { state: "choose"; firstName: string | null; slots: [string, string] };

/** What the family page shows for this lead right now. Null = no such lead. */
export async function familyView(leadId: string, now = new Date()): Promise<FamilyView | null> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { firstName: true, stage: true, tier: true, decisionMaker: true, visitSlotText: true } });
  if (!lead) return null;
  if (lead.stage === "OPTOUT" || lead.stage === "JUNK" || lead.tier === "JUNK") return { state: "closed" };
  if (lead.decisionMaker === FAMILY_DECISION) return { state: "done", firstName: lead.firstName, slot: lead.visitSlotText };
  if (lead.visitSlotText) return { state: "join", firstName: lead.firstName, slot: lead.visitSlotText };
  return { state: "choose", firstName: lead.firstName, slots: weekendSlots(now) };
}

export type FamilyAnswer = { ok: true; slot: string | null; already: boolean } | { ok: false; error: "not_found" | "closed" | "bad_slot" };

/**
 * The family tapped a slot (or "Haan, saath aayenge" when a visit is already booked). Runs saveQualification
 * with the agent's last answers plus the family's, so no other signal is lost and the stage never goes back.
 */
export async function familyAnswer(leadId: string, choice: { slot?: string; join?: boolean }, now = new Date()): Promise<FamilyAnswer> {
  const view = await familyView(leadId, now);
  if (!view) return { ok: false, error: "not_found" };
  if (view.state === "closed") return { ok: false, error: "closed" };
  if (view.state === "done") return { ok: true, slot: view.slot, already: true };

  let slot: string | undefined;
  if (view.state === "choose") {
    if (!choice.slot || !view.slots.includes(choice.slot)) return { ok: false, error: "bad_slot" };
    slot = choice.slot;
  } else if (!choice.join && !choice.slot) {
    return { ok: false, error: "bad_slot" };
  }

  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId }, select: { phone: true } });
  // Every agent save, oldest first, later answers winning: the agent's second save often carries only what changed.
  const saves = await prisma.qualification.findMany({ where: { leadId, source: "KIPPS_AGENT" }, orderBy: { createdAt: "asc" } });
  const base: Record<string, unknown> = {};
  for (const s of saves) {
    const parsed = qualificationPayloadSchema.safeParse({ ...((s.fields as Record<string, unknown> | null) ?? {}), phone: lead.phone });
    if (!parsed.success) continue;
    for (const [k, v] of Object.entries(parsed.data)) if (v !== undefined && v !== null) base[k] = v;
  }
  const q = qualificationPayloadSchema.parse({
    ...base,
    phone: lead.phone,
    decision_maker: FAMILY_DECISION,
    ...(slot ? { visit_slot: slot } : {}),
  });
  const saved = await saveQualification(q, { via: "family_page", slot: slot ?? null, join: !slot }, "FAMILY_PAGE");
  if ("error" in saved) return { ok: false, error: "not_found" };
  track(saved.persisted, "family_answer");

  const booked = slot ?? (view.state === "join" ? view.slot : null);
  await prisma.event.create({ data: { leadId, type: slot ? "family.visit_booked" : "family.joined", payload: { slot: booked } } });
  return { ok: true, slot: booked, already: false };
}
