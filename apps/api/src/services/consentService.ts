import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";

/**
 * Consent log (DPDP). Every opt-in, opt-out and call request is a row with its source and time, and an
 * event on the lead's timeline (`consent.<kind>`), so the proof pack and the lead page can show it.
 */
export type ConsentKind = "whatsapp_optin" | "updates_optin" | "updates_optout" | "optout" | "optin_again" | "call_request";

export async function recordConsent(leadId: string, kind: ConsentKind, source: string, detail?: Record<string, unknown>): Promise<void> {
  const json = (detail ?? undefined) as Prisma.InputJsonValue | undefined;
  await prisma.$transaction([
    prisma.consentRecord.create({ data: { leadId, kind, source, ...(json ? { detail: json } : {}) } }),
    prisma.event.create({ data: { leadId, type: `consent.${kind}`, payload: { source, ...(detail ?? {}) } as Prisma.InputJsonValue } }),
  ]);
}
