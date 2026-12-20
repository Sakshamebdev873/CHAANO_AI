import type { Lead } from "../generated/prisma/client.js";
import { track } from "../lib/background.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { mapLimit } from "../lib/mapLimit.js";
import { prisma } from "../lib/prisma.js";
import { sendLeadOpener } from "./followUpService.js";
import { LIVE_TAGS, toKippsContact, toKippsPayload } from "./leadService.js";

export type SyncOutcome = "synced" | "skipped:simulated" | "skipped:junk" | "skipped:no_consent" | "skipped:not_configured" | "skipped:missing" | "failed";

/** Uploads at least this big go to Kipps in one bulk_upload_text call instead of one upsert each. */
const BULK_MIN = 5;

const errorDetail = (err: unknown) =>
  err instanceof KippsError ? { message: err.message, status: err.status ?? null } : { message: String(err) };

const isClosed = (lead: Pick<Lead, "stage">) => lead.stage === "JUNK" || lead.stage === "OPTOUT";

function skipReason(lead: Lead, allowClosed = false): SyncOutcome | undefined {
  // Synthetic leads from `pnpm simulate` have made-up numbers: they must never reach Kipps or WhatsApp.
  if (lead.isSimulated) return "skipped:simulated";
  if (isClosed(lead) && !allowClosed) return "skipped:junk";
  if (!lead.consentAt) return "skipped:no_consent";
  if (!kipps.isConfigured()) return "skipped:not_configured";
  return undefined;
}

/**
 * Push one lead to Kipps. Junk and non-consenting leads never reach Kipps: no credits spent, no WhatsApp sent.
 *  1. Contact upsert through the Contacts REST API (skipped when a bulk upload already did it).
 *  2. If the Triage workflow webhook is set, this is not a contactOnly refresh and the workflow has not taken
 *     this lead before, push the lead there too. That starts qualification, and it is the backup route for the
 *     contact when step 1 fails.
 */
export async function syncLeadToKipps(leadId: string, opts: { contactDone?: boolean; contactOnly?: boolean; extraTags?: readonly string[]; /** Replaces why_hot while the lead has no score of its own. */ whyHot?: string } = {}): Promise<SyncOutcome> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return "skipped:missing";

  // Closed, but Kipps still has them as a hot lead: one field refresh takes the tags off. Nothing is sent to the buyer.
  const closedRefresh = isClosed(lead) && opts.contactOnly && lead.kippsSyncedAt !== null;
  const skip = skipReason(lead, closedRefresh);
  if (skip) {
    await prisma.event.create({ data: { leadId: lead.id, type: "kipps.skipped", payload: { reason: skip.replace("skipped:", "") } } });
    return skip;
  }

  let synced = Boolean(opts.contactDone);

  if (!opts.contactDone) {
    const body = toKippsContact(lead, opts.extraTags);
    if (opts.whyHot && !lead.whyHot) body.custom_fields.why_hot = opts.whyHot;
    try {
      const result = await kipps.upsertContact(body, closedRefresh ? LIVE_TAGS : []);
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.upsert", payload: { request: { ...body }, result: { ...result } } } });
      synced = true;
    } catch (err) {
      logger.error({ leadId, ...errorDetail(err) }, "kipps contact upsert failed");
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.upsert.failed", payload: errorDetail(err) } });
    }
  }

  // contactOnly: a field refresh after qualification. Pushing to the workflow again would restart the chat,
  // and so would a repeat form submit or a re-uploaded sheet: the workflow runs once per lead.
  const workflowDone =
    kipps.isTriageConfigured() && !opts.contactOnly
      ? Boolean(await prisma.event.findFirst({ where: { leadId: lead.id, type: "kipps.workflow" }, select: { id: true } }))
      : true;
  if (!workflowDone) {
    const payload = toKippsPayload(lead);
    try {
      const response = await kipps.triggerWorkflow(payload);
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.workflow", payload: { request: { ...payload }, response: (response ?? null) as never } } });
      synced = true;
    } catch (err) {
      logger.error({ leadId, ...errorDetail(err) }, "kipps workflow trigger failed");
      await prisma.event.create({ data: { leadId: lead.id, type: "kipps.workflow.failed", payload: errorDetail(err) } });
    }
  }

  if (!synced) return "failed";
  await prisma.lead.update({ where: { id: lead.id }, data: { kippsSyncedAt: new Date() } });

  // A new lead hears from us first (lead_opener); Riya answers their reply. Never on a field refresh.
  if (!opts.contactOnly) {
    try {
      await sendLeadOpener(lead);
    } catch (err) {
      logger.error({ leadId, err }, "lead opener crashed");
    }
  }
  return "synced";
}

/**
 * Upsert a batch of contacts in one bulk call. Returns the ids Kipps took without errors.
 * If any row fails, Kipps does not say which, so the caller retries all of them one by one.
 */
async function bulkUpsert(leadIds: string[]): Promise<Set<string>> {
  const leads = (await prisma.lead.findMany({ where: { id: { in: leadIds } } })).filter((l) => !skipReason(l));
  if (leads.length < BULK_MIN) return new Set();

  try {
    const result = await kipps.bulkUpsertContacts(leads.map((l) => toKippsContact(l)));
    logger.info({ ...result, errors: result.errors.length }, "kipps bulk upsert");
    if (result.failed > 0) {
      logger.warn({ failed: result.failed, errors: result.errors.slice(0, 5) }, "kipps bulk upsert had failures, retrying one by one");
      return new Set();
    }
    await prisma.event.createMany({
      data: leads.map((l) => ({ leadId: l.id, type: "kipps.upsert", payload: { via: "bulk", created: result.created, updated: result.updated } })),
    });
    return new Set(leads.map((l) => l.id));
  } catch (err) {
    logger.error(errorDetail(err), "kipps bulk upsert failed, retrying one by one");
    return new Set();
  }
}

/** Background sync for uploads, so the HTTP response does not wait on Kipps. */
export function enqueueKippsSync(leadIds: string[]): void {
  if (leadIds.length === 0) return;
  void (async () => {
    const done = kipps.isConfigured() && leadIds.length >= BULK_MIN ? await bulkUpsert(leadIds) : new Set<string>();
    const outcomes = await mapLimit(leadIds, 3, (id) =>
      syncLeadToKipps(id, { contactDone: done.has(id) }).catch((err) => {
        logger.error({ err, id }, "sync crashed");
        return "failed" as const;
      }),
    );
    logger.info({ total: outcomes.length, bulk: done.size }, "kipps batch sync done");
  })().catch((err) => logger.error({ err }, "kipps batch sync crashed"));
}

/**
 * Refresh a lead's Kipps contact fields (score, tier, why_hot, tags) in the background. Never restarts the workflow.
 * extraTags: a tag our state does not keep, e.g. "human-handoff" when the agent hands the chat over.
 */
export function refreshKippsContact(leadId: string, extraTags: readonly string[] = [], whyHot?: string): void {
  track(syncLeadToKipps(leadId, { contactOnly: true, extraTags, whyHot }), "kipps contact refresh");
}

/** A failed first sync is retried this many times, waiting RETRY_BASE_MS, then 2×, 4× after each failure. */
export const SYNC_RETRIES = 3;
const RETRY_BASE_MS = 5 * 60_000;
/** Leads older than this are left alone: a lead nobody reached for a day needs a person, not a retry loop. */
const RETRY_MAX_AGE_MS = 24 * 60 * 60_000;
const FAILED_TYPES = ["kipps.upsert.failed", "kipps.workflow.failed"];

/**
 * Worker step: a new lead whose first push to Kipps failed (Kipps down, a timeout) never reached WhatsApp,
 * and nothing tried again. Retry it with backoff, a few times, within a day of the lead coming in. The
 * normal sync rules still apply (consent, junk, simulated), and a successful retry sends the opener as usual.
 */
export async function retryFailedSyncs(now = new Date()): Promise<number> {
  if (!kipps.isConfigured()) return 0;
  const leads = await prisma.lead.findMany({
    where: {
      kippsSyncedAt: null,
      consentAt: { not: null },
      isSimulated: false,
      stage: { notIn: ["JUNK", "OPTOUT"] },
      createdAt: { gte: new Date(now.getTime() - RETRY_MAX_AGE_MS) },
      events: { some: { type: { in: FAILED_TYPES } } },
    },
    select: { id: true, events: { where: { type: { in: FAILED_TYPES } }, select: { createdAt: true }, orderBy: { createdAt: "desc" } } },
    take: 20,
  });
  let retried = 0;
  for (const lead of leads) {
    // One failed attempt can log two events (contact and workflow): count attempts a minute apart or more.
    const attempts = lead.events.filter((e, i, all) => i === 0 || all[i - 1]!.createdAt.getTime() - e.createdAt.getTime() > 60_000).length;
    if (attempts > SYNC_RETRIES) continue;
    const last = lead.events[0]!.createdAt.getTime();
    if (now.getTime() - last < RETRY_BASE_MS * 2 ** (attempts - 1)) continue;
    const outcome = await syncLeadToKipps(lead.id).catch((err: unknown) => {
      logger.error({ err, leadId: lead.id }, "sync retry crashed");
      return "failed" as const;
    });
    await prisma.event.create({ data: { leadId: lead.id, type: "kipps.retry", payload: { attempt: attempts, outcome } } });
    retried++;
  }
  return retried;
}
