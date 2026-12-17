// 7-day follow-up window and the updates opt-in against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "./env.js";
import { prisma } from "./lib/prisma.js";
import { sendDueFollowUps } from "./services/followUpService.js";
import { handleTap } from "./services/tapHandlers.js";

const run = process.env.DB_TESTS === "1";
const DAY = 86_400_000;

describe.skipIf(!run)("7-day window + opt-in (db)", { timeout: 30_000 }, () => {
  const saved = { demo: env.FOLLOWUP_DEMO_MINUTES, window: env.FOLLOWUP_WINDOW_DAYS, ask: env.OPTIN_ASK_DAYS };
  beforeEach(async () => {
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: undefined, FOLLOWUP_WINDOW_DAYS: 7, OPTIN_ASK_DAYS: 6 });
    await prisma.consentRecord.deleteMany();
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
  });
  afterAll(async () => {
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: saved.demo, FOLLOWUP_WINDOW_DAYS: saved.window, OPTIN_ASK_DAYS: saved.ask });
    await prisma.$disconnect();
  });

  it("a nurture due on day 8 without opt-in is skipped; after 'Haan, bhejte raho' it goes", async () => {
    const created = new Date(Date.now() - 8 * DAY);
    const lead = await prisma.lead.create({ data: { phone: "+919812344001", firstName: "Meera", tier: "WARM", stage: "WARM", createdAt: created } });
    await prisma.followUp.create({ data: { leadId: lead.id, kind: "warm_nurture", dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    expect(await prisma.followUp.findFirstOrThrow({ where: { leadId: lead.id } })).toMatchObject({ status: "SKIPPED", error: "outside_7_day_window" });

    await handleTap(lead, "optin_yes", new Date());
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).followUpOptIn).toBe(true);
    expect(await prisma.consentRecord.count({ where: { leadId: lead.id, kind: "updates_optin", source: "buyer_tap" } })).toBe(1);

    await prisma.followUp.updateMany({ where: { leadId: lead.id }, data: { status: "PENDING", error: null } });
    await sendDueFollowUps();
    expect(await prisma.followUp.findFirstOrThrow({ where: { leadId: lead.id } })).toMatchObject({ status: "LOGGED" });
  });

  it("'Nahi, abhi nahi': opted out of updates, logged as consent", async () => {
    const lead = await prisma.lead.create({ data: { phone: "+919812344002" } });
    await handleTap(lead, "optin_no", new Date());
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).followUpOptIn).toBe(false);
    expect(await prisma.consentRecord.count({ where: { leadId: lead.id, kind: "updates_optout" } })).toBe(1);
  });

  it("the opt-in ask moves when the buyer talked since it was planned", async () => {
    const lead = await prisma.lead.create({ data: { phone: "+919812344003", tier: "COLD", stage: "COLD", createdAt: new Date(Date.now() - 6 * DAY), lastInboundAt: new Date(Date.now() - DAY) } });
    await prisma.followUp.create({ data: { leadId: lead.id, kind: "updates_optin", dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    const row = await prisma.followUp.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(row.status).toBe("PENDING");
    expect(row.dueAt.getTime()).toBeGreaterThan(Date.now() + 4 * DAY);
  });
});
