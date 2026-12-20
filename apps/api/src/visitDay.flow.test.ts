// Visit day, no-show and post-visit feedback against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";
import { sendDueFollowUps } from "./services/followUpService.js";
import { handleTap } from "./services/tapHandlers.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const HOOK = { "X-Chhaano-Secret": "test-secret" };
const PHONE = "+919812342001";

async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set(HOOK).send({ phone: PHONE, ...body });
  await drain();
  return res;
}
const rows = async () =>
  Object.fromEntries((await prisma.followUp.findMany({ where: { kind: { in: ["visit_day", "visit_check", "visit_feedback"] } } })).map((f) => [f.kind, f]));
const lead = () => prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } });

/** A slot a few days ahead, as ISO IST, so it parses whatever today is. */
function slotInDays(days: number, hour: number): { text: string; at: Date } {
  const d = new Date(Date.now() + days * 86_400_000 + 5.5 * 3_600_000);
  const day = d.toISOString().slice(0, 10);
  const text = `${day}T${String(hour).padStart(2, "0")}:00:00+05:30`;
  return { text, at: new Date(text) };
}

describe.skipIf(!run)("visit day (db)", { timeout: 30_000 }, () => {
  // A local .env may set the demo timer: these tests are about real slot times.
  const demo = env.FOLLOWUP_DEMO_MINUTES;
  beforeEach(async () => {
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: undefined, VISIT_DAY_HOURS: 2, VISIT_NOSHOW_MINUTES: 60, VISIT_FEEDBACK_HOURS: 3 });
    await prisma.consentRecord.deleteMany();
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
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: demo });
    await prisma.$disconnect();
  });

  it("demo timer: 'visit ho nahi payi' still waits for the visit itself", async () => {
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: 2 });
    const a = slotInDays(3, 11);
    await save({ name: "Rohit", visit_slot: a.text });
    const r = await rows();
    expect(r.visit_check!.dueAt).toEqual(new Date(a.at.getTime() + 60 * 60_000));
    expect(r.visit_day!.dueAt.getTime()).toBeLessThan(Date.now() + 5 * 60_000);
    // Everything the demo timer sends, sent: no no-show for a visit three days away.
    await sendDueFollowUps(new Date(Date.now() + 20 * 60_000));
    expect(await prisma.event.count({ where: { type: "visit.no_show" } })).toBe(0);
  });

  it("plans the three rows at slot A, and moves all three when the visit moves to B", async () => {
    const a = slotInDays(3, 11);
    await save({ name: "Rohit", visit_slot: a.text });
    let r = await rows();
    expect(r.visit_day!.dueAt).toEqual(new Date(a.at.getTime() - 2 * 3_600_000));
    expect(r.visit_check!.dueAt).toEqual(new Date(a.at.getTime() + 60 * 60_000));
    expect(r.visit_feedback!.dueAt).toEqual(new Date(a.at.getTime() + 3 * 3_600_000));

    // visit_day for A already went out; then the buyer moves the visit.
    await prisma.followUp.update({ where: { id: r.visit_day!.id }, data: { status: "SENT", sentAt: new Date() } });
    const b = slotInDays(5, 16);
    await save({ visit_slot: b.text });
    r = await rows();
    expect(r.visit_day).toMatchObject({ status: "PENDING", dueAt: new Date(b.at.getTime() - 2 * 3_600_000) });
    expect(r.visit_check).toMatchObject({ status: "PENDING", dueAt: new Date(b.at.getTime() + 60 * 60_000) });
    expect(r.visit_feedback).toMatchObject({ status: "PENDING", dueAt: new Date(b.at.getTime() + 3 * 3_600_000) });
  });

  it("a visit moved to a time we cannot read: the old rows never fire", async () => {
    await save({ name: "Rohit", visit_slot: slotInDays(3, 11).text });
    await save({ visit_slot: "Saturday shaam" });
    const r = await rows();
    for (const k of ["visit_day", "visit_check", "visit_feedback"]) expect(r[k]).toMatchObject({ status: "SKIPPED", error: "slot_changed" });
    expect(await prisma.event.count({ where: { type: "followup.skipped" } })).toBeGreaterThan(0);
  });

  it("'Pahunch gaya' twice: the first time counts, the rep is told once, the no-show check skips", async () => {
    await save({ name: "Rohit", visit_slot: slotInDays(3, 11).text });
    const first = new Date();
    await prisma.lead.updateMany({ data: { visitSlot: first } }); // the visit is now
    await handleTap(await lead(), "arrived", first);
    await handleTap(await lead(), "arrived", new Date(first.getTime() + 60_000));
    const l = await lead();
    expect(l.visitAttendedAt).toEqual(first);
    expect(await prisma.event.count({ where: { type: "visit.attended" } })).toBe(1);
    const notice = await prisma.event.findFirstOrThrow({ where: { type: "arrived.logged" } });
    expect((notice.payload as { params: string[] }).params[0]).toBe("Rohit …2001");

    const r = await rows();
    await prisma.followUp.update({ where: { id: r.visit_check!.id }, data: { dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: r.visit_check!.id } })).toMatchObject({ status: "SKIPPED", error: "attended" });
    expect(await prisma.event.count({ where: { type: "visit.no_show" } })).toBe(0);
  });

  it("no tap by the check: visit.no_show and visit_missed; feedback is skipped", async () => {
    await save({ name: "Rohit", visit_slot: slotInDays(3, 11).text });
    const r = await rows();
    await prisma.followUp.updateMany({ where: { id: { in: [r.visit_check!.id, r.visit_feedback!.id] } }, data: { dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    expect(await prisma.event.count({ where: { type: "visit.no_show" } })).toBe(1);
    const missed = await prisma.event.findFirstOrThrow({ where: { type: "template.logged", payload: { path: ["kind"], equals: "visit_missed" } } });
    expect(missed.payload).toMatchObject({ params: ["Rohit", "Demo Heights"] });
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: r.visit_feedback!.id } })).toMatchObject({ status: "SKIPPED", error: "not_attended" });
  });

  it("'Pasand nahi aayi' → Riya saves the objection → the rep's card carries it; the rep had already called once", async () => {
    await save({ name: "Rohit", budget: "85 lakh", timeline: "2 mahine", visit_slot: slotInDays(3, 11).text });
    // The pre-visit card was acked.
    await prisma.escalation.updateMany({ data: { status: "ACKED", ackedAt: new Date() } });
    await handleTap(await lead(), "feedback_bad", new Date());
    expect((await lead()).visitFeedback).toBe("bad");
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(0); // waiting for the objection

    await save({ objection: "bahut mehenga hai" });
    expect((await lead()).objection).toBe("price: bahut mehenga hai");
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1);
    const cards = await prisma.event.findMany({ where: { type: "card.logged" }, orderBy: { createdAt: "asc" } });
    const why = (cards.at(-1)!.payload as { card: { why: string } }).card.why;
    expect(why).toContain("pasand nahi aayi");
    expect(why).toContain("objection: price: bahut mehenga hai");
    // The fallback row was used: nothing more goes out later.
    expect(await prisma.followUp.findFirstOrThrow({ where: { kind: "feedback_card" } })).toMatchObject({ status: "SENT", error: "objection_saved" });
  });

  it("'Theek thi' and no objection: the fallback sends the card; 'Bahut achhi' sends it at once", async () => {
    await save({ name: "Rohit", visit_slot: slotInDays(3, 11).text });
    await prisma.escalation.updateMany({ data: { status: "ACKED", ackedAt: new Date() } });
    await handleTap(await lead(), "feedback_ok", new Date());
    await prisma.followUp.updateMany({ where: { kind: "feedback_card" }, data: { dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1);

    await prisma.escalation.updateMany({ where: { status: "PENDING" }, data: { status: "ACKED", ackedAt: new Date() } });
    await handleTap(await lead(), "feedback_good", new Date());
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1);
  });
});
