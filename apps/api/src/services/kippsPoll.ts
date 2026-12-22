import { createHash } from "node:crypto";
import { normalizePhone, qualificationPayloadSchema } from "@chhaano/shared";
import { env } from "../env.js";
import { type KippsCampaignLead, kipps, kippsTime } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { saveQualification } from "./qualificationService.js";

const MAX_PAGES = 10;

/** Same result seen twice must not count twice. The hash goes into the Qualification row's fields. */
const fingerprint = (l: KippsCampaignLead) =>
  createHash("sha256")
    .update(JSON.stringify([l.lead_status ?? null, l.lead_status_params ?? null]))
    .digest("hex")
    .slice(0, 16);

async function alreadySeen(phone: string, hash: string): Promise<boolean> {
  const hit = await prisma.qualification.findFirst({
    where: { source: "KIPPS_AGENT", lead: { phone }, fields: { path: ["pollHash"], equals: hash } },
    select: { id: true },
  });
  return Boolean(hit);
}

/**
 * The agent's own save_qualification (webhook) is fresher than Lead Qualification's params. If one arrived
 * after Kipps' last workflow step (or Kipps gives no step time), the poll has nothing new to add for this lead.
 */
async function webhookCovered(phone: string, lastExecutedAt: Date | null): Promise<boolean> {
  const recent = await prisma.qualification.findMany({
    where: { source: "KIPPS_AGENT", lead: { phone } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { createdAt: true, fields: true },
  });
  const viaWebhook = recent.find((q) => (q.fields as { via?: unknown } | null)?.via !== "kipps_poll");
  if (!viaWebhook) return false;
  return !lastExecutedAt || viaWebhook.createdAt >= lastExecutedAt;
}

/**
 * Backup read (A7): pull the Triage campaign's qualified leads from Kipps and record any new result,
 * so the dashboard stays right even when the save_qualification API Function never reached us.
 * Lead Qualification's extract keys use the same names as save_qualification (budget, bhk, timeline...).
 */
export async function pollKippsQualifications(): Promise<{ seen: number; saved: number }> {
  const campaign = env.KIPPS_TRIAGE_CAMPAIGN_ID;
  if (!campaign || !kipps.isConfigured()) return { seen: 0, saved: 0 };

  let seen = 0;
  let saved = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { leads, hasMore } = await kipps.listCampaignLeads(campaign, { leadStatus: "Hot,Warm,Cold", page });
    for (const l of leads) {
      const rawPhone = l.phone_number ?? l.contact?.phone_number;
      const phone = rawPhone ? normalizePhone(rawPhone) : undefined;
      if (!phone?.ok || !l.lead_status) continue;
      seen++;
      const hash = fingerprint(l);
      try {
        // Only a result for the lead we have now. Kipps keeps old campaign entries per number: read after a reset
        // or a new enquiry, one booked a 3-day-old visit and the poll brought a deleted lead back (22 Dec).
        const ranAt = kippsTime(l.last_executed_at);
        const lead = await prisma.lead.findUnique({ where: { phone: phone.e164 }, select: { createdAt: true } });
        if (!lead || !ranAt || ranAt < lead.createdAt) continue;
        if (await alreadySeen(phone.e164, hash)) continue;
        if (await webhookCovered(phone.e164, ranAt)) continue;

        const params = (l.lead_status_params ?? {}) as Record<string, unknown>;
        const parsed = qualificationPayloadSchema.safeParse({ ...params, phone: phone.e164, lead_status: l.lead_status });
        if (!parsed.success) {
          logger.warn({ kippsLead: l.uuid, issue: parsed.error.issues[0]?.message }, "kipps poll: unreadable params");
          continue;
        }
        const out = await saveQualification(parsed.data, { via: "kipps_poll", pollHash: hash, kippsLeadId: l.uuid, lead_status: l.lead_status, params });
        if ("error" in out) continue;
        await out.persisted;
        saved++;
      } catch (err) {
        // One bad lead must not stop the poll (it would fail first on every run and block everyone after it).
        logger.error({ err, kippsLead: l.uuid }, "kipps poll: save failed");
      }
    }
    if (!hasMore) break;
  }
  if (saved > 0) logger.info({ seen, saved }, "kipps poll saved new results");
  return { seen, saved };
}
