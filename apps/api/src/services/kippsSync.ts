import { KippsError, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { mapLimit } from "../lib/mapLimit.js";
import { prisma } from "../lib/prisma.js";
import { toKippsPayload } from "./leadService.js";

export type SyncOutcome = "synced" | "skipped:junk" | "skipped:no_consent" | "skipped:not_configured" | "skipped:missing" | "failed";

/**
 * Push one lead to the Kipps "Triage" workflow (Contact upsert).
 * Junk and non-consenting leads never reach Kipps: no credits spent, no WhatsApp sent.
 */
export async function syncLeadToKipps(leadId: string): Promise<SyncOutcome> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return "skipped:missing";

  let outcome: SyncOutcome;
  if (lead.stage === "JUNK" || lead.stage === "OPTOUT") outcome = "skipped:junk";
  else if (!lead.consentAt) outcome = "skipped:no_consent";
  else if (!kipps.isTriageConfigured()) outcome = "skipped:not_configured";
  else {
    const payload = toKippsPayload(lead);
    try {
      const response = await kipps.upsertContact(payload);
      await prisma.lead.update({ where: { id: lead.id }, data: { kippsSyncedAt: new Date() } });
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.upsert", payload: { request: { ...payload }, response: (response ?? null) as never } } });
      return "synced";
    } catch (err) {
      const detail = err instanceof KippsError ? { message: err.message, status: err.status ?? null } : { message: String(err) };
      logger.error({ leadId, ...detail }, "kipps upsert failed");
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.upsert.failed", payload: detail } });
      return "failed";
    }
  }

  await prisma.event.create({ data: { leadId: lead.id, type: "kipps.skipped", payload: { reason: outcome.replace("skipped:", "") } } });
  return outcome;
}

/** Background sync for uploads, so the HTTP response does not wait on 500 webhook calls. */
export function enqueueKippsSync(leadIds: string[]): void {
  if (leadIds.length === 0) return;
  void mapLimit(leadIds, 3, (id) => syncLeadToKipps(id).catch((err) => logger.error({ err, id }, "sync crashed")))
    .then((outcomes) => logger.info({ total: outcomes.length }, "kipps batch sync done"));
}
