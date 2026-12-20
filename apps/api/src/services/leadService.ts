import { FAMILY_DECISION, FAMILY_TAG, KIPPS_CONTACT_TAG, parseBudgetInr, toKippsSource } from "@chhaano/shared";
import type { JunkReason, KippsContactBody, KippsContactPayload, KippsCustomFields, LeadParsed } from "@chhaano/shared";
import { env } from "../env.js";
import { Prisma } from "../generated/prisma/client.js";
import type { Lead } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";

/** All rows for one phone number from a single intake (one form post, or one file). */
export interface LeadGroup {
  e164: string;
  inputs: LeadParsed[];
  raws: unknown[];
  junkReason?: JunkReason;
  isSimulated?: boolean;
}

export interface UpsertResult {
  lead: Lead;
  created: boolean;
}

const PROFILE_FIELDS = ["firstName", "project", "location", "budget", "bhk"] as const;

/** First non-empty value across the rows, so later rows only fill gaps. */
function firstDefined<K extends (typeof PROFILE_FIELDS)[number]>(inputs: LeadParsed[], key: K): string | undefined {
  for (const input of inputs) {
    const v = input[key];
    if (v) return v;
  }
  return undefined;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Dedupe on phone. A new number creates a Lead; a known number bumps enquiryCount,
 * adds its sources and only fills profile fields that are still empty.
 * Every row becomes an Enquiry, and the change is logged as an Event.
 */
export async function upsertLeadGroup(group: LeadGroup): Promise<UpsertResult> {
  const profile = Object.fromEntries(PROFILE_FIELDS.map((k) => [k, firstDefined(group.inputs, k)])) as Record<
    (typeof PROFILE_FIELDS)[number],
    string | undefined
  >;
  // One project for now: the WhatsApp agent, its Knowledge Base and the approved opener only know PROJECT_NAME,
  // so a lead is always for it. Whatever project a form or a portal sheet named stays in the Enquiry's raw row.
  profile.project = env.PROJECT_NAME;
  const newSources = [...new Set(group.inputs.map((i) => i.source))];
  const consenting = group.inputs.find((i) => i.consent);
  const consentSource = consenting ? (consenting.consentSource ?? `${consenting.source}:opt-in`) : undefined;
  const count = group.inputs.length;

  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.lead.findUnique({ where: { phone: group.e164 } });

        let lead: Lead;
        if (!existing) {
          lead = await tx.lead.create({
            data: {
              phone: group.e164,
              ...profile,
              enquiryCount: count,
              sources: newSources,
              isSimulated: group.isSimulated ?? false,
              ...(consentSource ? { consentSource, consentAt: new Date() } : {}),
              ...(group.junkReason ? { stage: "JUNK", tier: "JUNK", junkReason: group.junkReason } : {}),
            },
          });
        } else {
          const fill: Prisma.LeadUpdateInput = {};
          for (const k of PROFILE_FIELDS) if (!existing[k] && profile[k]) fill[k] = profile[k];
          if (consentSource && !existing.consentAt) Object.assign(fill, { consentSource, consentAt: new Date() });
          lead = await tx.lead.update({
            where: { id: existing.id },
            data: {
              ...fill,
              enquiryCount: { increment: count },
              sources: [...new Set([...existing.sources, ...newSources])],
            },
          });
        }

        // Consent log (DPDP): the first opt-in this number gave us, with its source.
        if (consentSource && (!existing || !existing.consentAt)) {
          await tx.consentRecord.create({ data: { leadId: lead.id, kind: "whatsapp_optin", source: consentSource } });
          await tx.event.create({ data: { leadId: lead.id, type: "consent.whatsapp_optin", payload: { source: consentSource } } });
        }
        // A repeat enquiry is the buyer reaching out again: the 7-day follow-up window restarts.
        if (existing) await tx.lead.update({ where: { id: lead.id }, data: { lastInboundAt: new Date() } });

        await tx.enquiry.createMany({
          data: group.inputs.map((input, i) => ({
            leadId: lead.id,
            source: input.source,
            raw: (group.raws[i] ?? {}) as Prisma.InputJsonValue,
          })),
        });
        await tx.event.create({
          data: {
            leadId: lead.id,
            type: existing ? "lead.merged" : group.junkReason ? "lead.junk" : "lead.created",
            payload: { sources: newSources, rows: count, enquiryCount: lead.enquiryCount, junkReason: group.junkReason ?? null },
          },
        });
        return { lead, created: !existing };
      });
    } catch (err) {
      // Two requests raced to create the same phone: the retry finds the row and merges.
      if (attempt === 0 && isUniqueViolation(err)) continue;
      throw err;
    }
  }
}

export function toKippsPayload(lead: Lead): KippsContactPayload {
  const payload: KippsContactPayload = {
    phone: lead.phone,
    source: lead.sources.at(-1) ?? "form",
    sources: lead.sources.join(","),
    enquiry_count: lead.enquiryCount,
    stage: lead.stage.toLowerCase(),
  };
  if (lead.firstName) payload.first_name = lead.firstName;
  if (lead.project) payload.project = lead.project;
  if (lead.location) payload.location = lead.location;
  if (lead.budget) payload.budget_form = lead.budget;
  if (lead.bhk) payload.bhk_form = lead.bhk;
  if (lead.consentSource) payload.consent_source = lead.consentSource;
  if (lead.junkReason) payload.junk_reason = lead.junkReason;
  return payload;
}

/**
 * Tags for the lead's Kipps contact, set from our side so the Contacts screen is right even when the WhatsApp
 * agent skips its Tag Contact functions. Same names as the agent's tags. The PATCH keeps tags already there.
 */
export function contactTags(
  lead: Pick<Lead, "tier" | "stage" | "visitSlotText" | "visitSlot"> & Partial<Pick<Lead, "decisionMaker">>,
  extra: readonly string[] = [],
): string[] {
  const tags = [KIPPS_CONTACT_TAG];
  if (lead.stage === "OPTOUT" || lead.stage === "JUNK") return [...new Set([...tags, ...extra])];
  if (lead.tier === "HOT") tags.push("hot-lead");
  if (lead.stage === "VISIT_BOOKED" || lead.visitSlotText || lead.visitSlot) tags.push("visit-booked");
  if (lead.decisionMaker === FAMILY_DECISION) tags.push(FAMILY_TAG);
  return [...new Set([...tags, ...extra])];
}

/** Tags that say "contact this buyer": taken off the Kipps contact once they say STOP or turn out junk. */
export const LIVE_TAGS: readonly string[] = ["hot-lead", "visit-booked", FAMILY_TAG];

/** The lead as a Kipps Contact (Contacts REST API). Keys match `KIPPS_CUSTOM_FIELDS`. */
export function toKippsContact(lead: Lead, extraTags: readonly string[] = []): KippsContactBody {
  const fields: KippsCustomFields = {
    enquiry_count: lead.enquiryCount,
    stage: lead.stage.toLowerCase(),
    lead_sources: lead.sources.join(","),
  };
  const budget = parseBudgetInr(lead.budget);
  if (budget !== undefined) fields.budget = budget;
  if (lead.bhk) fields.bhk = lead.bhk;
  if (lead.location) fields.locality = lead.location;
  if (lead.project) fields.project = lead.project;
  if (lead.leadScore !== null) fields.lead_score = lead.leadScore;
  if (lead.tier) fields.tier = lead.tier.charAt(0) + lead.tier.slice(1).toLowerCase();
  if (lead.visitSlotText || lead.visitSlot) fields.visit_slot = lead.visitSlotText ?? lead.visitSlot?.toISOString();
  if (lead.stage === "OPTOUT") fields.why_hot = "Said STOP: do not message or call";
  else if (lead.stage === "JUNK") fields.why_hot = `Junk: ${lead.junkReason ?? "not a buyer"}`;
  else if (lead.whyHot) fields.why_hot = lead.whyHot;

  const body: KippsContactBody = {
    phone_number: lead.phone,
    source: toKippsSource(lead.sources[0]),
    tags: contactTags(lead, extraTags),
    custom_fields: fields,
  };
  if (lead.firstName) body.first_name = lead.firstName;
  return body;
}
