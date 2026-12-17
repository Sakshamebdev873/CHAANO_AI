import { createHash } from "node:crypto";
import { env } from "../env.js";
import { prisma } from "../lib/prisma.js";

/**
 * CP Shield: a timestamped proof pack per lead, so "who brought this buyer?" disputes with the developer are
 * settled by records, not memory. Our first contact, the buyer's consents, the visit and what happened, all
 * with times. The SHA-256 over the records (not the print time) lets the developer check nothing was edited since.
 */
export interface ProofPack {
  broker: { name: string; rera: string };
  lead: { name: string | null; phoneMasked: string; project: string };
  firstEnquiryAt: string;
  firstContactAt: string | null;
  enquiries: { source: string; at: string }[];
  consents: { kind: string; source: string; at: string }[];
  visit: { slot: string | null; confirmationSentAt: string | null; attendedAt: string | null; feedback: string | null };
  timeline: { type: string; at: string }[];
  generatedAt: string;
  sha256: string;
}

/** Events that prove the lead was ours and what we did. Internal noise (syncs, planning) stays out. */
const PROOF_EVENTS = [
  "lead.created",
  "lead.merged",
  "template.sent",
  "qual.saved",
  "call.started",
  "visit.attended",
  "visit.no_show",
  "visit.feedback",
  "arrived.sent",
  "card.sent",
  "escalation.acked",
];

/** "+919812345678" → "+91 ••••• •5678": enough to match, never the number. */
export function maskPhone(e164: string): string {
  const last4 = e164.slice(-4);
  return e164.startsWith("+91") ? `+91 ••••• •${last4}` : `•••• ${last4}`;
}

/** JSON with keys sorted at every level, so the same pack always hashes the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export async function buildProofPack(leadId: string, now = new Date()): Promise<ProofPack | null> {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    include: {
      enquiries: { orderBy: { createdAt: "asc" }, select: { source: true, createdAt: true } },
      consents: { orderBy: { at: "asc" }, select: { kind: true, source: true, at: true } },
      events: { where: { type: { in: PROOF_EVENTS } }, orderBy: { createdAt: "asc" }, select: { type: true, payload: true, createdAt: true }, take: 500 },
    },
  });
  if (!lead) return null;

  const confirmation = lead.events.find((e) => e.type === "template.sent" && (e.payload as { kind?: unknown } | null)?.kind === "visit_confirmation");
  const body: Omit<ProofPack, "sha256"> = {
    broker: { name: env.BROKER_NAME, rera: env.BROKER_RERA },
    lead: { name: lead.firstName, phoneMasked: maskPhone(lead.phone), project: lead.project ?? env.PROJECT_NAME },
    firstEnquiryAt: (lead.enquiries[0]?.createdAt ?? lead.createdAt).toISOString(),
    firstContactAt: lead.firstContactAt?.toISOString() ?? null,
    enquiries: lead.enquiries.map((e) => ({ source: e.source, at: e.createdAt.toISOString() })),
    consents: lead.consents.map((c) => ({ kind: c.kind, source: c.source, at: c.at.toISOString() })),
    visit: {
      slot: lead.visitSlotText,
      confirmationSentAt: confirmation?.createdAt.toISOString() ?? null,
      attendedAt: lead.visitAttendedAt?.toISOString() ?? null,
      feedback: lead.visitFeedback,
    },
    timeline: lead.events.map((e) => ({ type: e.type, at: e.createdAt.toISOString() })),
    generatedAt: now.toISOString(),
  };
  // The records only, not generatedAt: the same records always give the same hash, so a pack can be re-checked later.
  const { generatedAt: _issued, ...records } = body;
  return { ...body, sha256: createHash("sha256").update(canonicalJson(records)).digest("hex") };
}
