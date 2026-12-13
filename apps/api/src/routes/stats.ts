import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";

export const statsRouter = Router();

const query = z.object({ scope: z.enum(["all", "real", "simulated"]).default("all") });

/**
 * "500 → 15" (#13). One call gives the dashboard everything: the funnel, tier counts,
 * junk by source and reason, visits and the escalation monitor. Cheap enough to poll every 3 sec.
 */
statsRouter.get("/api/stats/funnel", requireServer, async (req, res) => {
  const { scope } = query.parse(req.query);
  const where: Prisma.LeadWhereInput = scope === "all" ? {} : { isSimulated: scope === "simulated" };
  const sim = scope === "all" ? Prisma.empty : Prisma.sql`AND "isSimulated" = ${scope === "simulated"}`;

  const [totals, tiers, stages, bySource, byReason, escalations, ackTimes] = await Promise.all([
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
    updatedAt: new Date().toISOString(),
  });
});
