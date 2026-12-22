import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";

export const statsRouter = Router();

/** Riya's failed replies count toward the dashboard warning for this long. */
const RIYA_ERROR_WINDOW_MS = 30 * 60_000;

const query = z.object({ scope: z.enum(["all", "real", "simulated"]).default("all") });

/**
 * "500 → 15" (#13). One call gives the dashboard everything: the funnel, tier counts,
 * junk by source and reason, visits and the escalation monitor. Cheap enough to poll every 3 sec.
 */
statsRouter.get("/api/stats/funnel", requireServer, async (req, res) => {
  const { scope } = query.parse(req.query);
  const where: Prisma.LeadWhereInput = scope === "all" ? {} : { isSimulated: scope === "simulated" };
  const sim = scope === "all" ? Prisma.empty : Prisma.sql`AND "isSimulated" = ${scope === "simulated"}`;

  const [totals, tiers, stages, bySource, byReason, escalations, ackTimes, visits, firstReplies, riyaErrors] = await Promise.all([
    prisma.lead.aggregate({ where, _count: { _all: true }, _sum: { enquiryCount: true } }),
    prisma.lead.groupBy({ by: ["tier"], where, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["stage"], where, _count: { _all: true } }),
    prisma.$queryRaw<{ source: string | null; total: bigint; junk: bigint; hot: bigint }[]>`
      SELECT sources[1] AS source,
             count(*) AS total,
             count(*) FILTER (WHERE tier = 'JUNK') AS junk,
             count(*) FILTER (WHERE tier = 'HOT') AS hot
      FROM "Lead" WHERE true ${sim}
      GROUP BY 1 ORDER BY total DESC LIMIT 12`,
    prisma.$queryRaw<{ reason: string | null; count: bigint }[]>`
      SELECT "junkReason" AS reason, count(*) AS count
      FROM "Lead" WHERE tier = 'JUNK' ${sim}
      GROUP BY 1 ORDER BY count DESC LIMIT 10`,
    prisma.escalation.groupBy({ by: ["status"], where: { lead: where }, _count: { _all: true } }),
    prisma.escalation.findMany({ where: { lead: where, status: "ACKED", ackedAt: { not: null } }, select: { createdAt: true, ackedAt: true }, take: 500 }),
    visitFunnel(where),
    // Not buyers who wrote to us first: they were "answered" the moment we knew them, which made the median 0 s.
    prisma.lead.findMany({ where: { ...where, firstContactAt: { not: null }, NOT: { events: { some: { type: "lead.created", payload: { path: ["via"], equals: "save_qualification" } } } } }, select: { createdAt: true, firstContactAt: true }, take: 2000 }),
    // Riya answering with Kipps' error line (bad LLM key or quota), whatever the scope: the agent is shared.
    prisma.event.findMany({ where: { type: "riya.error", createdAt: { gte: new Date(Date.now() - RIYA_ERROR_WINDOW_MS) } }, orderBy: { createdAt: "desc" }, select: { createdAt: true }, take: 100 }),
  ]);

  const tierCount = (t: string | null) => tiers.find((x) => x.tier === t)?._count._all ?? 0;
  const stageCount = (s: string) => stages.find((x) => x.stage === s)?._count._all ?? 0;
  const unique = totals._count._all;
  const junk = tierCount("JUNK");
  const hot = tierCount("HOT");
  const warm = tierCount("WARM");
  const cold = tierCount("COLD");

  const ackMinutes = ackTimes.map((e) => ((e.ackedAt as Date).getTime() - e.createdAt.getTime()) / 60_000).sort((a, b) => a - b);
  const median = ackMinutes.length ? Math.round(ackMinutes[Math.floor(ackMinutes.length / 2)] as number) : null;
  const escCount = (s: string) => escalations.find((x) => x.status === s)?._count._all ?? 0;

  res.json({
    scope,
    funnel: [
      { key: "enquiries", label: "Enquiries in", value: totals._sum.enquiryCount ?? 0 },
      { key: "unique", label: "Unique buyers", value: unique },
      { key: "real", label: "Real buyers (junk out)", value: unique - junk },
      { key: "qualified", label: "Qualified on WhatsApp", value: hot + warm + cold },
      { key: "warm", label: "Warm or hot", value: hot + warm },
      { key: "hot", label: "Hot: to a rep", value: hot },
    ],
    tiers: { HOT: hot, WARM: warm, COLD: cold, UNKNOWN: tierCount("UNKNOWN"), JUNK: junk, NEW: tierCount(null) },
    stages: Object.fromEntries(stages.map((s) => [s.stage, s._count._all])),
    visitsBooked: stageCount("VISIT_BOOKED"),
    optedOut: stageCount("OPTOUT"),
    duplicatesMerged: (totals._sum.enquiryCount ?? 0) - unique,
    junkBySource: bySource.map((r) => ({ source: r.source ?? "unknown", total: Number(r.total), junk: Number(r.junk), hot: Number(r.hot) })),
    junkByReason: byReason.map((r) => ({ reason: r.reason ?? "unspecified", count: Number(r.count) })),
    escalations: { pending: escCount("PENDING"), escalated: escCount("ESCALATED"), acked: escCount("ACKED"), medianAckMinutes: median },
    visits,
    speedToLead: speedToLead(firstReplies),
    riya: { failedReplies: riyaErrors.length, lastErrorAt: riyaErrors[0]?.createdAt.toISOString() ?? null },
    updatedAt: new Date().toISOString(),
  });
});

/** Booked → attended ("Pahunch gaya") → no-show → feedback. Our own funnel data, since no market data exists. */
async function visitFunnel(where: Prisma.LeadWhereInput) {
  const attendedOr: Prisma.LeadWhereInput[] = [{ visitAttendedAt: { not: null } }, { events: { some: { type: "visit.attended" } } }];
  const [booked, attended, noShow, feedback] = await Promise.all([
    prisma.lead.count({ where: { ...where, visitSlotText: { not: null } } }),
    // A buyer who came back for a second visit still attended the first; one who tapped late did come after all.
    prisma.lead.count({ where: { ...where, OR: attendedOr } }),
    prisma.lead.count({ where: { ...where, events: { some: { type: "visit.no_show" } }, NOT: { OR: attendedOr } } }),
    prisma.lead.groupBy({ by: ["visitFeedback"], where: { ...where, visitFeedback: { not: null } }, _count: { _all: true } }),
  ]);
  const fb = (k: string) => feedback.find((f) => f.visitFeedback === k)?._count._all ?? 0;
  return { booked, attended, noShow, feedback: { good: fb("good"), ok: fb("ok"), bad: fb("bad") } };
}

/** Median seconds from the enquiry to our first message (same middle-element rule as the ack median). */
export function speedToLead(rows: { createdAt: Date; firstContactAt: Date | null }[]): { medianSeconds: number | null; count: number } {
  const secs = rows
    .filter((r) => r.firstContactAt)
    .map((r) => Math.max(0, ((r.firstContactAt as Date).getTime() - r.createdAt.getTime()) / 1000))
    .sort((a, b) => a - b);
  return { medianSeconds: secs.length ? Math.round(secs[Math.floor(secs.length / 2)] as number) : null, count: secs.length };
}
