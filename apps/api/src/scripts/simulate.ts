// Usage: pnpm --filter @chhaano/api simulate [--count 500] [--seed 2026] [--clear]
// Replaces the simulated leads (isSimulated=true) with a fresh, reproducible batch scored by the shared
// rubric. Real leads are never touched. Simulated leads never sync to Kipps (kippsSync skips them).
// --clear only deletes the simulated leads.
import { parseArgs } from "node:util";
import { scoreLead } from "@chhaano/shared";
import type { Prisma, Stage } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { generateSimulation, summarize } from "../services/simulation.js";

const { values } = parseArgs({
  options: { count: { type: "string", default: "500" }, seed: { type: "string", default: "2026" }, clear: { type: "boolean", default: false } },
});

const lakhs = (inr: number) => (inr >= 1e7 ? `${+(inr / 1e7).toFixed(2)} Cr` : `${Math.round(inr / 1e5)}L`);
const FINANCING = { own_funds: "own funds", pre_approved: "loan pre-approved", checking: "checking loan eligibility", unknown: "not sure" } as const;
const DECIDER = { self: "self", joint_present: "with spouse, both visit", joint_absent: "spouse/family decides too", someone_else: "for a family member" } as const;

const stageFor = (tier: string, hasVisit: boolean, optout: boolean): Stage => {
  if (optout) return "OPTOUT";
  if (tier === "HOT") return hasVisit ? "VISIT_BOOKED" : "HOT_HANDED_OFF";
  if (tier === "WARM") return "WARM";
  if (tier === "COLD") return "COLD";
  if (tier === "JUNK") return "JUNK";
  return "CONTACTED";
};

try {
  const removed = await prisma.lead.deleteMany({ where: { isSimulated: true } });
  console.log(`removed ${removed.count} old simulated leads`);
  if (values.clear) process.exit(0);

  const sims = generateSimulation({ count: Number(values.count), seed: Number(values.seed) }).filter((s) => !s.e164.startsWith("invalid:"));
  // Spread "arrival" over the last 7 days so the table looks like a real week of enquiries.
  const now = Date.now();
  const createdAt = (i: number) => new Date(now - Math.floor(((sims.length - i) / sims.length) * 7 * 86_400_000));

  const rows: Prisma.LeadCreateManyInput[] = sims.map((s, i) => {
    const first = s.enquiries[0];
    const tier = s.junkReason ? "JUNK" : (s.result?.tier ?? "UNKNOWN");
    const optout = s.junkReason === "agent:optout";
    const visit = s.signals?.visitSlot ?? null;
    return {
      phone: s.e164,
      firstName: first?.firstName ?? null,
      project: first?.project ?? null,
      location: first?.location ?? null,
      budget: first?.budget ?? null,
      bhk: first?.bhk ?? null,
      sources: [...new Set(s.enquiries.map((e) => e.source))],
      enquiryCount: s.enquiries.length,
      isSimulated: true,
      consentSource: "simulation",
      consentAt: createdAt(i),
      tier,
      leadScore: s.junkReason ? null : (s.result?.score ?? null),
      stage: stageFor(tier, Boolean(visit), optout),
      timelineMonths: typeof s.signals?.timeline === "number" ? Math.round(s.signals.timeline) : null,
      // What the (simulated) chat learned wins over the form, as in a real qualification save.
      ...(s.signals?.budgetInr ? { budget: lakhs(s.signals.budgetInr) } : {}),
      ...(s.signals?.bhk ? { bhk: s.signals.bhk } : {}),
      loanStatus: s.signals?.financing ? FINANCING[s.signals.financing] : null,
      decisionMaker: s.signals?.decisionMaker ? DECIDER[s.signals.decisionMaker] : null,
      purpose: s.signals?.motivation && s.signals.motivation !== "none" ? (s.signals.motivation === "investment" ? "investment" : "own home") : null,
      visitSlotText: visit,
      whyHot: s.junkReason ? (s.result?.reasons.join("; ") ?? null) : (s.whyHot ?? null),
      junkReason: s.junkReason ?? null,
      createdAt: createdAt(i),
    };
  });

  // skipDuplicates: a made-up number that happens to match a real lead is left out, never overwritten.
  const leads = await prisma.lead.createManyAndReturn({ data: rows, skipDuplicates: true, select: { id: true, phone: true } });
  const idByPhone = new Map(leads.map((l) => [l.phone, l.id]));

  const enquiries: Prisma.EnquiryCreateManyInput[] = [];
  const quals: Prisma.QualificationCreateManyInput[] = [];
  for (const s of sims) {
    const leadId = idByPhone.get(s.e164);
    if (!leadId) continue;
    for (const e of s.enquiries) enquiries.push({ leadId, source: e.source, raw: { ...e, simulated: true } });
    const result = s.result ?? (s.replied ? undefined : scoreLead({ replied: false }));
    if (result && s.replied) {
      quals.push({
        leadId,
        source: "RUBRIC",
        score: result.score,
        tier: result.tier,
        fields: { simulated: true, signals: result.signals, reasons: result.reasons } as unknown as Prisma.InputJsonValue,
        summary: s.whyHot ?? result.reasons.join("; "),
      });
    }
  }
  await prisma.enquiry.createMany({ data: enquiries });
  await prisma.qualification.createMany({ data: quals });

  const sum = summarize(sims);
  console.log(`created ${leads.length} simulated leads from ${sum.enquiries} enquiries (${sims.length - leads.length} skipped: number already used by a real lead)`);
  console.log(`tiers: ${Object.entries(sum.tiers).map(([t, n]) => `${t} ${n}`).join(", ")}`);
  console.log(`=> ${sum.enquiries} → ${sum.tiers.HOT} hot buyers for the rep`);
} finally {
  await prisma.$disconnect();
}
