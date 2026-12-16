// Open questions end to end against a real Postgres: noted once, the chat goes on, the rep card carries it.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const HOOK = { "X-Chhaano-Secret": "test-secret" };
const PHONE = "+91 98123 40088";

async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set(HOOK).send(body);
  await drain();
  return res;
}

describe.skipIf(!run)("open questions (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.qualification.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.rep.deleteMany();
    await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101", isBackup: false } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("is noted once on the timeline, never hands off, and rides on the rep card when the lead turns HOT", async () => {
    const first = await save({ phone: PHONE, name: "Rohit", bhk: "3 BHK", open_question: "Photos aur floor plan bhejo?" });
    expect(first.status).toBe(200);
    expect(first.body.open_question).toBe("noted");
    expect(first.body.next).toContain("Do NOT hand off");

    // Riya repeats the save with the same question, reworded only in case and punctuation.
    const again = await save({ phone: PHONE, open_question: "photos aur floor plan bhejo" });
    expect(again.body.open_question).toBe("already_noted");

    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340088" } });
    const noted = await prisma.event.findMany({ where: { leadId: lead.id, type: "qual.open_question" } });
    expect(noted).toHaveLength(1);
    expect((noted[0]!.payload as { question: string }).question).toBe("Photos aur floor plan bhejo?");
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "human.handoff" } })).toBe(0);
    expect(await prisma.escalation.count({ where: { leadId: lead.id } })).toBe(0);

    // A different question is a second entry; then a visit slot turns the lead HOT and the card carries the newest.
    await save({ phone: PHONE, open_question: "Kaunsa floor khali hai?" });
    const hot = await save({ phone: PHONE, budget: "80L–1.2Cr", timeline: "2 mahine", visit_slot: "Saturday 11am" });
    expect(hot.body.tier).toBe("HOT");
    expect(hot.body.open_question).toBeUndefined();
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "qual.open_question" } })).toBe(2);
    const card = await prisma.event.findFirstOrThrow({ where: { leadId: lead.id, type: "card.logged" } });
    expect((card.payload as { card: { why: string } }).card.why).toContain("Asked: Kaunsa floor khali hai?");
  });

  it("a save without a question records nothing extra", async () => {
    const res = await save({ phone: PHONE, bhk: "2 BHK", open_question: "null" });
    expect(res.status).toBe(200);
    expect(res.body.open_question).toBeUndefined();
    expect(await prisma.event.count({ where: { type: "qual.open_question" } })).toBe(0);
  });
});
