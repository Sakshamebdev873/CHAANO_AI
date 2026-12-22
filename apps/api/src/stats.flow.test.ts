// Visit funnel and speed to lead against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { speedToLead } from "./routes/stats.js";

const run = process.env.DB_TESTS === "1";

describe("speedToLead", () => {
  it("median of first-contact delays", () => {
    const c = new Date("2026-12-17T10:00:00Z");
    const at = (s: number) => new Date(c.getTime() + s * 1000);
    expect(speedToLead([{ createdAt: c, firstContactAt: at(30) }, { createdAt: c, firstContactAt: at(90) }, { createdAt: c, firstContactAt: at(60) }])).toEqual({ medianSeconds: 60, count: 3 });
    expect(speedToLead([])).toEqual({ medianSeconds: null, count: 0 });
  });
});

describe.skipIf(!run)("visit funnel (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.consentRecord.deleteMany();
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("Riya's failed replies in the last 30 minutes show; older ones don't", async () => {
    const l = await prisma.lead.create({ data: { phone: "+919812345011" } });
    const ok = await request(createApp()).get("/api/stats/funnel").set({ "X-Server-Secret": "test-server-secret" });
    expect(ok.body.riya).toEqual({ failedReplies: 0, lastErrorAt: null });
    await prisma.event.create({ data: { leadId: l.id, type: "riya.error", payload: {}, createdAt: new Date(Date.now() - 45 * 60_000) } });
    const recent = await prisma.event.create({ data: { leadId: l.id, type: "riya.error", payload: {} } });
    const res = await request(createApp()).get("/api/stats/funnel?scope=simulated").set({ "X-Server-Secret": "test-server-secret" });
    expect(res.body.riya).toEqual({ failedReplies: 1, lastErrorAt: recent.createdAt.toISOString() });
  });

  it("booked → attended → no-show → feedback, and speed to lead", async () => {
    const c = new Date("2026-12-17T10:00:00Z");
    const at = (s: number) => new Date(c.getTime() + s * 1000);
    await prisma.lead.create({ data: { phone: "+919812345001", createdAt: c, firstContactAt: at(30), visitSlotText: "Sat 11am", visitAttendedAt: at(9000), visitFeedback: "good" } });
    const noShow = await prisma.lead.create({ data: { phone: "+919812345002", createdAt: c, firstContactAt: at(60), visitSlotText: "Sun 4pm" } });
    await prisma.event.create({ data: { leadId: noShow.id, type: "visit.no_show", payload: {} } });
    await prisma.lead.create({ data: { phone: "+919812345003", createdAt: c, firstContactAt: at(90), visitSlotText: "Mon 6pm" } });

    // Wrote to us first: no first reply of ours to time.
    const inbound = await prisma.lead.create({ data: { phone: "+919812345004", createdAt: c, firstContactAt: c } });
    await prisma.event.create({ data: { leadId: inbound.id, type: "lead.created", payload: { via: "save_qualification" } } });

    const res = await request(createApp()).get("/api/stats/funnel").set({ "X-Server-Secret": "test-server-secret" });
    expect(res.status).toBe(200);
    expect(res.body.visits).toEqual({ booked: 3, attended: 1, noShow: 1, feedback: { good: 1, ok: 0, bad: 0 } });
    expect(res.body.speedToLead).toEqual({ medianSeconds: 60, count: 3 });
  });
});
