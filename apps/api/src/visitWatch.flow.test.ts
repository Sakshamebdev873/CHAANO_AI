// Visits Riya confirmed without saving, and the rep card after a moved visit (live test, 20 Dec 2026), on a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { drain } from "./lib/background.js";
import type { KippsChat } from "./lib/kipps.js";
import { prisma } from "./lib/prisma.js";
import { parseVisitSlot } from "./services/followUpService.js";
import { detectUnsavedVisits } from "./services/visitWatch.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const PHONE = "+919812342778";

async function save(body: Record<string, unknown>) {
  await request(app).post("/hooks/kipps/qualification").set({ "X-Chhaano-Secret": "test-secret" }).send({ phone: PHONE, ...body });
  await drain();
}
const lead = () => prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } });
const cards = async () => (await prisma.event.findMany({ where: { type: "card.logged" }, orderBy: { createdAt: "asc" } })).map((e) => (e.payload as { card: { visit: string } }).card.visit);

/** The buyer asks for a slot and Riya says it is noted, `ago` ms before now. */
function claimed(slot: string, ago = 25_000, phone = PHONE): () => Promise<KippsChat[]> {
  const t = Date.now() - ago;
  return async () => [
    {
      phone,
      manual: false,
      messages: [
        { role: "user", content: `Visit ${slot} kar do`, at: new Date(t - 3_000) },
        { role: "assistant", content: `Aapka site visit ${slot} ke liye note kar liya hai.||Apna email bata dijiye.`, at: new Date(t) },
      ],
    },
  ];
}
const watch = async (chats: () => Promise<KippsChat[]>) => {
  const n = await detectUnsavedVisits(new Date(), chats);
  await drain();
  return n;
};

describe.skipIf(!run)("visits confirmed in the chat (db)", { timeout: 30_000 }, () => {
  const before = env.FOLLOWUP_DEMO_MINUTES;
  beforeEach(async () => {
    env.FOLLOWUP_DEMO_MINUTES = undefined;
    for (const t of ["consentRecord", "followUp", "escalation", "qualification", "event", "enquiry", "lead", "rep"] as const) await (prisma[t] as { deleteMany: () => Promise<unknown> }).deleteMany();
    await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101", isBackup: false } });
  });
  afterAll(async () => {
    env.FOLLOWUP_DEMO_MINUTES = before;
    await prisma.$disconnect();
  });
  /** As if every earlier save happened long before the chat lines. */
  // Saved an hour ago: the lead and its events are older than the chat lines the watch reads.
  const longAgo = async () => {
    await prisma.event.updateMany({ data: { createdAt: new Date(Date.now() - 3_600_000) } });
    await prisma.lead.updateMany({ data: { createdAt: new Date(Date.now() - 3_600_000) } });
  };

  it("a moved visit Riya did not save is saved, once", async () => {
    await save({ name: "Rohit", visit_slot: "Sunday 5:30pm" });
    await longAgo();
    const chats = claimed("Tuesday 11am");
    expect(await watch(chats)).toBe(1);
    expect((await lead()).visitSlot).toEqual(parseVisitSlot("Tuesday 11am"));
    expect(await prisma.event.count({ where: { type: "visit.from_chat" } })).toBe(1);
    const saves = await prisma.qualification.count();
    expect(await watch(chats)).toBe(0);
    expect(await prisma.qualification.count()).toBe(saves);
  });

  it("a visit Riya confirmed before this lead was created is not saved (an old chat with the same number)", async () => {
    await save({ name: "Rohit" });
    expect(await watch(claimed("Tuesday 11am", 25_000))).toBe(0);
    expect((await lead()).visitSlot).toBeNull();
  });

  it("a first visit from a buyer we never saved", async () => {
    expect(await watch(claimed("Tuesday 11am"))).toBe(1);
    expect(await lead()).toMatchObject({ stage: "VISIT_BOOKED", tier: "HOT" });
  });

  it("nothing to do when Riya did save it", async () => {
    await save({ visit_slot: "Tuesday 11am" });
    expect(await watch(claimed("Tuesday 11am"))).toBe(0);
  });

  it("a visit moved after that line (the family page) is left alone", async () => {
    const chats = claimed("Tuesday 11am");
    await save({ visit_slot: "Sunday 5:30pm" });
    expect(await watch(chats)).toBe(0);
    expect((await lead()).visitSlot).toEqual(parseVisitSlot("Sunday 5:30pm"));
  });

  it("nothing for a buyer who said STOP, a rep, or a time the site is closed", async () => {
    await save({ name: "Rohit" });
    await prisma.lead.updateMany({ data: { stage: "OPTOUT" } });
    expect(await watch(claimed("Tuesday 11am"))).toBe(0);
    await prisma.lead.updateMany({ data: { stage: "QUALIFYING" } });
    expect(await watch(claimed("Tuesday 3am"))).toBe(0);
    expect((await lead()).visitSlotText).toBeNull();
    expect(await watch(claimed("Tuesday 11am", 25_000, "+919800000101"))).toBe(0);
    expect(await prisma.lead.count()).toBe(1);
  });

  it("a save that fails is tried again on the next tick", async () => {
    await save({ name: "Rohit" });
    await longAgo();
    const chats = claimed("Tuesday 11am");
    const spy = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db blip"));
    expect(await watch(chats)).toBe(0);
    spy.mockRestore();
    expect(await watch(chats)).toBe(1);
  });

  it("a visit moved while the rep's card is open: the new time goes out on the same card", async () => {
    await save({ name: "Rohit", visit_slot: "Sunday 5:30pm" });
    await save({ visit_slot: "Tuesday 11am" });
    expect(await prisma.escalation.count()).toBe(1);
    const sent = await cards();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe((await lead()).visitSlotText);
    expect(sent[1]).toContain("11am");
    // The same visit sent again with another answer is no news.
    await save({ visit_slot: "Tuesday 11am", loan_status: "pre-approved" });
    expect(await cards()).toHaveLength(2);
  });
});
