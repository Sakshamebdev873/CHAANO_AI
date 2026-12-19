// Dashboard redesign B: the API pieces the new pages read. Run with: DB_TESTS=1 pnpm test redesign
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { drain } from "./lib/background.js";
import { weekendSlots } from "./services/familyService.js";
import { prisma } from "./lib/prisma.js";
import { ackToken } from "./services/escalationService.js";
import { forgetEscalationMinutes } from "./services/workspaceSettings.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const SERVER = { "X-Server-Secret": "test-server-secret" };
const HOOK = { "X-Chhaano-Secret": "test-secret" };

/** A Kipps save that makes the lead HOT, so an escalation opens. */
async function hotSave(phone: string) {
  const res = await request(app)
    .post("/hooks/kipps/qualification")
    .set(HOOK)
    .send({ phone, name: "Rahul", budget: "90 lakh", bhk: "3BHK", locality: "Wakad", timeline: "2 mahine", loan_status: "pre-approved", decision_maker: "khud", visit_slot: weekendSlots()[0], lead_status: "Hot", lead_score: 84 });
  await drain();
  expect(res.status).toBe(200);
  return prisma.escalation.findFirstOrThrow({ where: { lead: { phone: `+91${phone}` } }, orderBy: { createdAt: "desc" } });
}
const windowMinutes = (e: { createdAt: Date; dueAt: Date }) => (e.dueAt.getTime() - e.createdAt.getTime()) / 60_000;

const EXPORT_HEADER = "Name,Phone,Wants,Project,Budget,Sources,Tier,Score,Stage,Why,Came in";

describe.skipIf(!run)("redesign api (db)", () => {
  beforeEach(async () => {
    await prisma.storedFile.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.qualification.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.user.deleteMany();
    await prisma.workspaceSetting.deleteMany();
    forgetEscalationMinutes();
  });
  afterAll(async () => {
    // Leave no stored backup window behind: other test files (and the dev DB) expect the env value.
    await prisma.workspaceSetting.deleteMany();
    await prisma.$disconnect();
  });

  async function threeLeads() {
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345611", firstName: "Asha", source: "99acres" });
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345612", firstName: "Bala", source: "99acres" });
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345613", firstName: "Chitra", source: "magicbricks" });
  }

  it("GET /api/leads filters by source and gives the total across pages", async () => {
    await threeLeads();
    const first = await request(app).get("/api/leads?source=99acres&limit=1").set(SERVER);
    expect(first.status).toBe(200);
    expect(first.body.leads).toHaveLength(1);
    expect(first.body.total).toBe(2);
    expect(first.body.nextCursor).toBeTruthy();

    const second = await request(app).get(`/api/leads?source=99acres&limit=1&cursor=${first.body.nextCursor}`).set(SERVER);
    expect(second.body.leads).toHaveLength(1);
    expect(second.body.total).toBe(2);
    expect(second.body.leads[0].id).not.toBe(first.body.leads[0].id);
  });

  it("GET /api/leads/export gives a CSV with the same filters", async () => {
    await threeLeads();
    const res = await request(app).get("/api/leads/export?source=magicbricks").set(SERVER);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="chhaano-leads-\d{4}-\d{2}-\d{2}\.csv"$/);
    const lines = res.text.replace(/^﻿/, "").split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(EXPORT_HEADER);
    expect(lines[1]).toContain("Chitra");
  });

  it("GET /api/leads/export needs the server secret", async () => {
    const res = await request(app).get("/api/leads/export");
    expect(res.status).toBe(401);
  });

  describe("backup window", () => {
    beforeEach(async () => {
      await prisma.rep.deleteMany();
      await prisma.rep.createMany({
        data: [
          { name: "Asha", phone: "+919800000101", isBackup: false },
          { name: "Bharat", phone: "+919800000102", isBackup: true },
        ],
      });
    });

    it("GET /api/workspace falls back to the env value", async () => {
      const res = await request(app).get("/api/workspace").set(SERVER);
      expect(res.status).toBe(200);
      expect(res.body.escalationMinutesSource).toBe("env");
      expect(typeof res.body.escalationMinutes).toBe("number");
      expect(res.body.connections).toBeTruthy();
    });

    it("PATCH /api/workspace stores the minutes", async () => {
      const res = await request(app).patch("/api/workspace").set(SERVER).send({ escalationMinutes: 20 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ escalationMinutes: 20, escalationMinutesSource: "stored" });
      const get = await request(app).get("/api/workspace").set(SERVER);
      expect(get.body).toMatchObject({ escalationMinutes: 20, escalationMinutesSource: "stored" });
    });

    it.each([[{ escalationMinutes: 0 }], [{ escalationMinutes: 121 }], [{ escalationMinutes: 7.5 }], [{ escalationMinutes: "abc" }], [{}]])(
      "PATCH /api/workspace rejects %j and keeps the stored value",
      async (body) => {
        await request(app).patch("/api/workspace").set(SERVER).send({ escalationMinutes: 20 });
        const res = await request(app).patch("/api/workspace").set(SERVER).send(body);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("invalid_body");
        const get = await request(app).get("/api/workspace").set(SERVER);
        expect(get.body.escalationMinutes).toBe(20);
      },
    );

    it("PATCH /api/workspace needs the server secret", async () => {
      const res = await request(app).patch("/api/workspace").send({ escalationMinutes: 20 });
      expect(res.status).toBe(401);
    });

    it("new escalations use the stored minutes; open ones keep their dueAt", { timeout: 30_000 }, async () => {
      const before = await hotSave("9812340101");
      const beforeWindow = windowMinutes(before);
      await request(app).patch("/api/workspace").set(SERVER).send({ escalationMinutes: beforeWindow === 20 ? 25 : 20 });
      const want = beforeWindow === 20 ? 25 : 20;

      const after = await hotSave("9812340102");
      expect(Math.abs(windowMinutes(after) - want)).toBeLessThan(5 / 60);
      const reread = await prisma.escalation.findUniqueOrThrow({ where: { id: before.id } });
      expect(reread.dueAt.getTime()).toBe(before.dueAt.getTime());
    });
  });

  describe("reps today and the ack page", () => {
    beforeEach(async () => {
      await prisma.rep.deleteMany();
    });

    it("GET /api/reps counts calls since IST midnight separately", async () => {
      const rep = await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101" } });
      const a = await prisma.lead.create({ data: { phone: "+919812340201" } });
      const b = await prisma.lead.create({ data: { phone: "+919812340202" } });
      const now = Date.now();
      const day = 86_400_000;
      await prisma.escalation.create({ data: { leadId: a.id, repId: rep.id, status: "ACKED", createdAt: new Date(now - 4 * 60_000), dueAt: new Date(now + 60_000), ackedAt: new Date(now) } });
      await prisma.escalation.create({
        data: { leadId: b.id, repId: rep.id, status: "ACKED", createdAt: new Date(now - day - 10 * 60_000), dueAt: new Date(now - day), ackedAt: new Date(now - day) },
      });
      const res = await request(app).get("/api/reps").set(SERVER);
      expect(res.status).toBe(200);
      expect(res.body.reps[0]).toMatchObject({ acked: 2, ackedToday: 1, medianAckMinutesToday: 4 });
    });

    it("GET /api/reps counts today's calls even after thousands of older ones", { timeout: 60_000 }, async () => {
      const rep = await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101" } });
      const lead = await prisma.lead.create({ data: { phone: "+919812340204" } });
      const old = new Date(Date.now() - 3 * 86_400_000);
      await prisma.escalation.createMany({
        data: Array.from({ length: 2000 }, () => ({ leadId: lead.id, repId: rep.id, status: "ACKED" as const, createdAt: old, dueAt: old, ackedAt: old })),
      });
      const now = Date.now();
      await prisma.escalation.create({ data: { leadId: lead.id, repId: rep.id, status: "ACKED", createdAt: new Date(now - 2 * 60_000), dueAt: new Date(now), ackedAt: new Date(now) } });
      const res = await request(app).get("/api/reps").set(SERVER);
      expect(res.body.reps[0]).toMatchObject({ acked: 2001, ackedToday: 1, medianAckMinutesToday: 2 });
    });

    it("GET /api/reps gives null median when nobody called today", async () => {
      await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101" } });
      const res = await request(app).get("/api/reps").set(SERVER);
      expect(res.body.reps[0]).toMatchObject({ ackedToday: 0, medianAckMinutesToday: null });
    });

    it("GET /api/ack/:token includes what the rep needs before the call", async () => {
      const rep = await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101" } });
      const lead = await prisma.lead.create({ data: { phone: "+919812340203", firstName: "Rahul", bhk: "3BHK", location: "Wakad", budget: "90 lakh", timelineMonths: 2 } });
      const esc = await prisma.escalation.create({ data: { leadId: lead.id, repId: rep.id, dueAt: new Date(Date.now() + 15 * 60_000) } });
      const res = await request(app).get(`/api/ack/${ackToken(esc.id)}`).set(SERVER);
      expect(res.status).toBe(200);
      expect(res.body.lead).toMatchObject({ firstName: "Rahul", bhk: "3BHK", location: "Wakad", budget: "90 lakh", timelineMonths: 2 });
      expect(res.body.createdAt).toBe(esc.createdAt.toISOString());
    });
  });
});
