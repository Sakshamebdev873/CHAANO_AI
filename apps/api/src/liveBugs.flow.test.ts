// The bugs found in the live WhatsApp + voice test on 18 Dec 2026, against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";
import { detectBuyerTaps } from "./services/buyerTapWatch.js";
import { callOnRequest, recoverInterrupted, sendDueFollowUps } from "./services/followUpService.js";
import { handleTap } from "./services/tapHandlers.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const PHONE = "+919812342777";
const HOUR = 3_600_000;

async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set({ "X-Chhaano-Secret": "test-secret" }).send({ phone: PHONE, ...body });
  await drain();
  return res.body as { next: string; loan_check?: string; cost_sheet?: string; tier: string };
}
const lead = () => prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } });
const count = (type: string) => prisma.event.count({ where: { type } });
const iso = (at: Date) => at.toISOString();

describe.skipIf(!run)("live test 18 Dec (db)", { timeout: 30_000 }, () => {
  const before = { FOLLOWUP_DEMO_MINUTES: env.FOLLOWUP_DEMO_MINUTES, DEMO_CALL_TO: env.DEMO_CALL_TO, CALL_START_HOUR: env.CALL_START_HOUR, CALL_END_HOUR: env.CALL_END_HOUR };
  beforeEach(async () => {
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: undefined, DEMO_CALL_TO: undefined, CALL_START_HOUR: 0, CALL_END_HOUR: 24 });
    for (const t of ["consentRecord", "followUp", "escalation", "qualification", "event", "enquiry", "lead", "rep"] as const) await (prisma[t] as { deleteMany: () => Promise<unknown> }).deleteMany();
    await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101", isBackup: false } });
  });
  afterAll(async () => {
    Object.assign(env, before);
    await prisma.$disconnect();
  });

  it("18 LPA is a real loan, not ₹0", async () => {
    const r = await save({ bhk: "3BHK", budget: "1 Cr", monthly_income: "18 LPA", existing_emi: "15k", savings: "20 lakh" });
    expect((await lead()).monthlyIncome).toBe(150_000);
    expect(r.loan_check).not.toContain("₹0");
  });

  it("a BHK said on the voice call still gets its cost sheet", async () => {
    await save({ bhk: "तीन BHK" });
    expect((await lead()).bhk).toBe("3 BHK");
    expect((await save({ wants_cost_sheet: "true" })).cost_sheet).toContain("3 BHK");
  });

  it("the slot repeated after the visit does not book it again next week", async () => {
    await save({ name: "Rohit", visit_slot: "Saturday 4pm" });
    const past = new Date((await lead()).visitSlot!.getTime() - 7 * 24 * HOUR);
    await prisma.lead.updateMany({ data: { visitSlot: past } });
    const planned = await count("followup.planned");
    await save({ visit_slot: "Saturday 4pm", loan_status: "pre-approved" });
    await save({ visit_slot: "Sat 4pm" });
    expect((await lead()).visitSlot).toEqual(past);
    expect(await count("followup.planned")).toBe(planned);
    // Unless they asked to reschedule: then the same words are a new booking.
    await handleTap(await lead(), "reschedule", new Date());
    await save({ visit_slot: "Saturday 4pm" });
    expect((await lead()).visitSlot!.getTime()).toBeGreaterThan(Date.now());
    expect(await count("followup.planned")).toBeGreaterThan(planned);
  });

  it("a reworded slot does not send a second confirmation", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    await save({ visit_slot: "Sat 4:00 PM" });
    expect(await prisma.event.count({ where: { type: "template.logged", payload: { path: ["kind"], equals: "visit_confirmation" } } })).toBe(1);
  });

  it("'Reschedule' stops the old slot's messages; a tap read after the new slot was saved leaves the new ones alone", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    const tapped = new Date();
    await handleTap(await lead(), "reschedule", tapped);
    expect(await prisma.followUp.count({ where: { kind: { startsWith: "visit_" }, status: "PENDING" } })).toBe(0);
    await save({ visit_slot: "Sunday 11am" });
    const pending = await prisma.followUp.count({ where: { kind: { startsWith: "visit_" }, status: "PENDING" } });
    expect(pending).toBeGreaterThanOrEqual(3);
    await handleTap(await lead(), "reschedule", tapped); // late read
    expect(await prisma.followUp.count({ where: { kind: { startsWith: "visit_" }, status: "PENDING" } })).toBe(pending);
  });

  it("a second visit can be attended too, and the funnel keeps the first", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    await prisma.lead.updateMany({ data: { visitSlot: new Date() } });
    await handleTap(await lead(), "arrived", new Date());
    expect((await lead()).visitAttendedAt).not.toBeNull();
    await save({ visit_slot: "Sunday 11am" });
    expect((await lead()).visitAttendedAt).toBeNull();
    const res = await request(app).get("/api/stats/funnel").set({ "X-Server-Secret": env.SERVER_SECRET ?? "test-secret" });
    expect(res.body.visits).toMatchObject({ booked: 1, attended: 1 });
  });

  it("no visit, or a visit days away: 'aa gaya' does not alert the rep", async () => {
    await save({ bhk: "2" });
    await handleTap(await lead(), "arrived", new Date());
    await save({ visit_slot: "kal 4 baje" });
    await prisma.lead.updateMany({ data: { visitSlot: new Date(Date.now() + 48 * HOUR) } });
    await handleTap(await lead(), "arrived", new Date());
    expect((await lead()).visitAttendedAt).toBeNull();
    expect(await count("arrived.logged")).toBe(0);
  });

  it("late tap after the no-show check: counted as attended, not as a no-show", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    await prisma.lead.updateMany({ data: { visitSlot: new Date(Date.now() - HOUR) } });
    await prisma.followUp.updateMany({ where: { kind: "visit_check" }, data: { dueAt: new Date(Date.now() - 1000) } });
    await sendDueFollowUps();
    expect(await count("visit.no_show")).toBe(1);
    await handleTap(await lead(), "arrived", new Date());
    const res = await request(app).get("/api/stats/funnel").set({ "X-Server-Secret": env.SERVER_SECRET ?? "test-secret" });
    expect(res.body.visits).toMatchObject({ attended: 1, noShow: 0 });
  });

  it("bad feedback while a rep card is still open: the rep gets the news on that card", async () => {
    await save({ name: "Rohit", visit_slot: "Saturday 4pm" });
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1);
    await handleTap(await lead(), "feedback_bad", new Date());
    const r = await save({ objection: "price bahut zyada hai" });
    expect(await prisma.escalation.count()).toBe(1);
    const cards = await prisma.event.findMany({ where: { type: "card.logged" }, orderBy: { createdAt: "asc" } });
    expect(cards).toHaveLength(2);
    expect(JSON.stringify(cards[1]!.payload)).toContain("price bahut zyada hai");
    expect(r.next).not.toContain("Bahut badhiya");
    expect(r.next).toContain("Shukriya batane ke liye");
  });

  it("the reason is saved before the tap is read: the card goes at once, not after the fallback", async () => {
    await save({ name: "Rohit", visit_slot: "Saturday 4pm" });
    const tapped = new Date();
    await save({ objection: "Pasand nahi aayi" }); // Riya saves the button text
    expect((await lead()).objection).toBeNull();
    await save({ objection: "location door hai" });
    await handleTap(await lead(), "feedback_bad", tapped);
    expect(await count("visit.feedback_card")).toBe(1);
    expect(await prisma.followUp.count({ where: { kind: "feedback_card", status: "PENDING" } })).toBe(0);
  });

  it("a booked HOT buyer is not asked for a slot again, nor promised the call after every answer", async () => {
    expect((await save({ name: "Rohit", visit_slot: "Saturday 4pm" })).next).toContain("Bahut badhiya");
    const again = (await save({ loan_status: "pre-approved" })).next;
    expect(again).not.toContain("Bahut badhiya");
    expect(again).toContain("already booked");
  });

  it("a HOT buyer's next question does not card the rep again after a timeout; a new visit time does", async () => {
    await save({ name: "Rohit", visit_slot: "Saturday 4pm" });
    await prisma.escalation.updateMany({ data: { status: "ESCALATED" } });
    await save({ bhk: "3BHK", wants_cost_sheet: "true" });
    await save({ visit_slot: "Saturday 4pm", loan_status: "pre-approved" });
    expect(await prisma.escalation.count()).toBe(1);
    await save({ visit_slot: "Sunday 11am" });
    expect(await prisma.escalation.count()).toBe(2);
    // Hours later nobody has called: the buyer writing again is worth a new card.
    await prisma.escalation.updateMany({ data: { status: "ESCALATED", createdAt: new Date(Date.now() - 7 * HOUR) } });
    await save({ notes: "possession kab hai" });
    expect(await prisma.escalation.count()).toBe(3);
  });

  it("a moved visit tells Riya the old time, so the calendar invite moves instead of doubling", async () => {
    const first = await save({ visit_slot: "Sunday 4pm" });
    expect(first.next).not.toContain("reschedule_appointment");
    const said = new Date();
    await detectBuyerTaps(said, async () => [{ phone: PHONE, manual: false, messages: [{ role: "user", content: "Rohit@Example.com hai", at: said }] }]);
    const moved = (await save({ visit_slot: "Sunday 5:30 baje" })) as Record<string, string>;
    expect(moved).toMatchObject({ old_visit_time: "16:00", visit_time: "17:30" });
    expect(moved.next).toContain("original_time=16:00");
    expect(moved.next).toContain("email=rohit@example.com");
    // The same slot sent again with another answer: no second "Slot note kar liya" or email question.
    const same = (await save({ visit_slot: "Sunday 5:30 baje", loan_status: "pre-approved" })) as Record<string, string>;
    expect(same).toMatchObject({ visit_time: "17:30" });
    expect(same.next).not.toContain("Slot note kar liya");
  });

  it("a call asked for a later time: no call now, one clear line back", async () => {
    const r = await save({ open_question: "call chahiye: kal shaam 6 baje" });
    expect(r.next).toContain("aapka time bata diya hai");
    expect(r.next).not.toContain("confirm karwa");
    expect(await count("consent.call_request")).toBe(0);
  });

  it("the tap and Riya's save at the same moment make one call", async () => {
    await save({ name: "Rohit" });
    const l = await lead();
    const out = await Promise.all([callOnRequest(l, "buyer_tap"), callOnRequest(l, "chat_request")]);
    expect(out.filter((o) => o === "duplicate")).toHaveLength(1);
    expect(await count("consent.call_request")).toBe(1);
  });

  it("a tap whose handling fails is tried again on the next tick", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    await prisma.lead.updateMany({ data: { visitSlot: new Date() } });
    const at = new Date();
    const chats = async () => [{ phone: PHONE, manual: false, messages: [{ role: "user", content: "Button: Pahunch gaya", at }] }];
    const spy = vi.spyOn(prisma.lead, "updateMany").mockRejectedValueOnce(new Error("db blip"));
    expect(await detectBuyerTaps(new Date(), chats)).toBe(0);
    spy.mockRestore();
    expect(await detectBuyerTaps(new Date(), chats)).toBe(1);
    expect(iso((await lead()).visitAttendedAt!)).toBe(iso(at));
  });

  it("rows left in SENDING by a crash go out; ones that were sent do not go twice", async () => {
    await save({ visit_slot: "Saturday 4pm" });
    const l = await lead();
    const due = new Date(Date.now() - 60_000);
    await prisma.followUp.updateMany({ where: { kind: { in: ["visit_day", "visit_feedback"] } }, data: { status: "SENDING", dueAt: due } });
    await prisma.event.create({ data: { leadId: l.id, type: "template.sent", payload: { kind: "visit_day" } } });
    expect(await recoverInterrupted()).toBe(2);
    const rows = Object.fromEntries((await prisma.followUp.findMany()).map((f) => [f.kind, f.status]));
    expect(rows).toMatchObject({ visit_day: "SENT", visit_feedback: "PENDING" });
  });
});
