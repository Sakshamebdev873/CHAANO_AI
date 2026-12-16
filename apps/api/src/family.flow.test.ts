// Family loop end to end against a real Postgres: Riya's save → family link → page → open → slot → HOT.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import { FAMILY_DECISION } from "@chhaano/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";
import { familyToken, weekendSlots } from "./services/familyService.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const HOOK = { "X-Chhaano-Secret": "test-secret" };

const CHAT = {
  phone: "+91 98123 40077",
  name: "Priya",
  bhk: "3 BHK",
  locality: "Wakad",
  budget: "80L–1.2Cr",
  timeline: "2 mahine",
  loan_status: "own funds",
  possession: "koi bhi",
  decision_maker: "wife se puchna padega",
  answers: 5,
};

async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set(HOOK).send(body);
  await drain();
  return res;
}

const events = async (leadId: string) => (await prisma.event.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } })).map((e) => e.type);

describe.skipIf(!run)("family loop (db)", { timeout: 30_000 }, () => {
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

  it("the family line gets the link once; the page opens; a slot makes the lead HOT with a rep card", async () => {
    const first = await save(CHAT);
    expect(first.status).toBe(200);
    expect(first.body.tier).not.toBe("HOT");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340077" } });
    const token = familyToken(lead.id);
    expect(first.body.family_link).toBe(`https://family.test/f/${token}`);
    expect(first.body.next).toContain("word for word");

    // The next save with the same line does not offer it again.
    const second = await save({ phone: CHAT.phone, decision_maker: "wife se puchna padega", notes: "payment plan bhejo" });
    expect(second.body.family_link).toBeUndefined();

    // GET (as WhatsApp's preview bot does) records nothing; the page's beacon does.
    const page = await request(app).get(`/f/${token}`);
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.text).toContain("Priya ji ne aapke saath share kiya");
    expect(page.text).not.toContain("9812340077");
    expect(await events(lead.id)).not.toContain("family.opened");
    await request(app).post(`/f/${token}/opened`).expect(204);
    await request(app).post(`/f/${token}/opened`).expect(204);
    const opened = await prisma.event.findMany({ where: { leadId: lead.id, type: "family.opened" } });
    expect(opened).toHaveLength(1);
    expect((opened[0]!.payload as { count: number }).count).toBe(2);

    // A slot that the page did not offer is refused.
    await request(app).post(`/f/${token}/visit`).type("form").send({ slot: "Mon 1 Jan, 3am" }).expect(303);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).decisionMaker).not.toBe(FAMILY_DECISION);

    const [sat] = weekendSlots();
    const tap = await request(app).post(`/f/${token}/visit`).type("form").send({ slot: sat });
    expect(tap.status).toBe(303);
    expect(tap.headers.location).toBe(`/f/${token}`);
    await drain();

    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after).toMatchObject({ tier: "HOT", stage: "VISIT_BOOKED", decisionMaker: FAMILY_DECISION, visitSlotText: sat });
    // The agent's other answers were kept: bhk, budget, timeline, loan still score.
    const rubric = await prisma.qualification.findFirst({ where: { leadId: lead.id, source: "RUBRIC" }, orderBy: { createdAt: "desc" } });
    const signals = (rubric!.fields as { signals: { key: string; points: number }[] }).signals;
    expect(signals.find((s) => s.key === "decision")?.points).toBe(10);
    expect(signals.find((s) => s.key === "financing")?.points).toBe(10);
    expect(signals.find((s) => s.key === "possession")?.points).toBe(6);
    expect(await prisma.qualification.count({ where: { leadId: lead.id, source: "FAMILY_PAGE" } })).toBe(1);
    expect(await prisma.escalation.count({ where: { leadId: lead.id, status: "PENDING" } })).toBe(1);
    const types = await events(lead.id);
    expect(types).toEqual(expect.arrayContaining(["family.link_offered", "family.opened", "family.visit_booked", "escalation.opened"]));
    expect(types.filter((t) => t === "template.logged" || t === "template.sent").length).toBeGreaterThan(0); // visit_confirmation

    // The page now thanks them; a second tap changes nothing.
    const done = await request(app).get(`/f/${token}`);
    expect(done.text).toContain("Dhanyavaad");
    expect(done.text).not.toContain("<button");
    await request(app).post(`/f/${token}/visit`).type("form").send({ slot: sat }).expect(303);
    await drain();
    expect(await prisma.qualification.count({ where: { leadId: lead.id, source: "FAMILY_PAGE" } })).toBe(1);

    // A later agent save with the old line does not undo the family's answer.
    await save({ phone: CHAT.phone, decision_maker: "wife se puchna padega" });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).decisionMaker).toBe(FAMILY_DECISION);
  });

  it("visit already booked: the family can only join; an opted-out lead gets facts only; a bad token is 404", async () => {
    await save({ ...CHAT, visit_slot: "Sat 19 Dec, 4pm" });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340077" } });
    const token = familyToken(lead.id);
    const page = await request(app).get(`/f/${token}`);
    expect(page.text).toContain('name="join"');
    await request(app).post(`/f/${token}/visit`).type("form").send({ join: "1" }).expect(303);
    await drain();
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after).toMatchObject({ decisionMaker: FAMILY_DECISION, visitSlotText: "Sat 19 Dec, 4pm", stage: "VISIT_BOOKED" });
    expect(await events(lead.id)).toContain("family.joined");

    await prisma.lead.update({ where: { id: lead.id }, data: { stage: "OPTOUT", decisionMaker: "wife" } });
    const closed = await request(app).get(`/f/${token}`);
    expect(closed.status).toBe(200);
    expect(closed.text).not.toContain("<button");
    await request(app).post(`/f/${token}/visit`).type("form").send({ join: "1" }).expect(303);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).stage).toBe("OPTOUT");

    await request(app).get(`/f/${lead.id}.forged`).expect(404);
    await request(app).post(`/f/${lead.id}.forged/visit`).type("form").send({ join: "1" }).expect(404);
  });
});
