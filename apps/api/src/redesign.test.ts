// Dashboard redesign B: the API pieces the new pages read. Run with: DB_TESTS=1 pnpm test redesign
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const SERVER = { "X-Server-Secret": "test-server-secret" };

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
  });
  afterAll(async () => {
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
});
