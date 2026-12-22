// Integration tests for qualification → tier → escalation → ack, against a real Postgres.
// Run with: DB_TESTS=1 pnpm test
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { createApp } from "./app.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";
import { kipps } from "./lib/kipps.js";
import { checkDeliveries } from "./services/deliveryService.js";
import { ackToken, cardNotReceived, escalateDue, handOffToHuman } from "./services/escalationService.js";
import { env } from "./env.js";
import { sendDueFollowUps } from "./services/followUpService.js";
import { weekendSlots } from "./services/familyService.js";
import { reopenIfRestarted } from "./services/tapHandlers.js";
import { detectBuyerTaps } from "./services/buyerTapWatch.js";
import { detectHandoffs } from "./services/handoffWatch.js";
import { detectRepAcks } from "./services/repAckWatch.js";

/** A coming weekend day: a slot in the past is refused. */
const SLOT = weekendSlots()[0];
const run = process.env.DB_TESTS === "1";
const app = createApp();
const HOOK = { "X-Chhaano-Secret": "test-secret" };
const SERVER = { "X-Server-Secret": "test-server-secret" };

const HOT = {
  phone: "+91 98123 40001",
  name: "Rahul",
  budget: "90 lakh",
  bhk: "3BHK",
  locality: "Wakad",
  timeline: "2 mahine",
  loan_status: "pre-approved",
  decision_maker: "khud",
  visit_slot: SLOT,
  lead_status: "Hot",
  lead_score: 84,
};

/** Post a save and wait for its after-response writes, as the next Kipps call would see them. */
async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set(HOOK).send(body);
  await drain();
  return res;
}

describe.skipIf(!run)("qualification flow (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.workspaceSetting.deleteMany(); // a backup time saved in the UI would change the 15 min below
    await prisma.escalation.deleteMany();
    await prisma.qualification.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.rep.deleteMany();
    await prisma.rep.createMany({
      data: [
        { name: "Asha", phone: "+919800000101", isBackup: false },
        { name: "Bharat", phone: "+919800000102", isBackup: true },
      ],
    });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects calls without the hook secret", async () => {
    const res = await request(app).post("/hooks/kipps/qualification").send(HOT);
    expect(res.status).toBe(401);
  });

  it("hot buyer: two Qualification rows, VISIT_BOOKED, escalation for the primary rep, card logged", async () => {
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812340001", source: "99acres", consent: true });
    await drain();

    const t0 = Date.now();
    const res = await request(app).post("/hooks/kipps/qualification").set(HOOK).send(HOT);
    expect(Date.now() - t0).toBeLessThan(2000); // Kipps gives up at ~5 sec; the writes come after the reply
    await drain();
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, tier: "HOT", stage: "VISIT_BOOKED" });

    const lead = await prisma.lead.findUniqueOrThrow({
      where: { phone: "+919812340001" },
      include: { qualifications: true, escalations: { include: { rep: true } }, events: true },
    });
    expect(lead.tier).toBe("HOT");
    expect(lead.visitSlotText).toBe(SLOT);
    expect(lead.whyHot).toMatch(/^Score \d+/);
    expect(lead.qualifications.map((q) => q.source).sort()).toEqual(["KIPPS_AGENT", "RUBRIC"]);
    expect(lead.qualifications.find((q) => q.source === "KIPPS_AGENT")).toMatchObject({ score: 84, tier: "HOT" });
    expect(lead.escalations).toHaveLength(1);
    expect(lead.escalations[0]?.rep.name).toBe("Asha");
    expect(lead.events.map((e) => e.type)).toEqual(expect.arrayContaining(["qual.saved", "escalation.opened", "card.logged"]));
  });

  it("a second save does not open a second escalation, and keeps the booked visit", async () => {
    await save(HOT);
    const again = await save({ phone: HOT.phone, notes: "floor plan bhejo" });
    expect(again.body.stage).toBe("VISIT_BOOKED");
    expect(await prisma.escalation.count()).toBe(1);
  });

  it("two saves arriving at the same moment: one escalation, one rep card", async () => {
    const [a, b] = await Promise.all([
      request(app).post("/hooks/kipps/qualification").set(HOOK).send(HOT),
      request(app).post("/hooks/kipps/qualification").set(HOOK).send({ ...HOT, notes: "jaldi call karo" }),
    ]);
    await drain();
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await prisma.lead.count({ where: { phone: "+919812340001" } })).toBe(1);
    expect(await prisma.escalation.count()).toBe(1);
    expect(await prisma.event.count({ where: { type: "card.logged" } })).toBe(1);
  });

  it("the database allows one PENDING escalation per lead; openEscalation keeps the first", async () => {
    await save(HOT);
    const first = await prisma.escalation.findFirstOrThrow();
    await expect(
      prisma.escalation.create({ data: { leadId: first.leadId, repId: first.repId, dueAt: new Date() } }),
    ).rejects.toMatchObject({ code: "P2002" });
    const { openEscalation } = await import("./services/escalationService.js");
    expect((await openEscalation(first.leadId))?.id).toBe(first.id);
    expect(await prisma.escalation.count()).toBe(1);
  });

  it("a later save that scores lower never moves a HOT lead back to WARM or starts nurture", async () => {
    // A lead the rep already has, with no visit booked (HOT from an earlier save or a handoff).
    const { visit_slot: _slot, ...noVisit } = HOT;
    await save(noVisit);
    await prisma.lead.update({ where: { phone: "+919812340001" }, data: { stage: "HOT_HANDED_OFF", tier: "HOT", leadScore: 80 } });
    const { openEscalation } = await import("./services/escalationService.js");
    const lead0 = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340001" } });
    await openEscalation(lead0.id);
    await prisma.followUp.deleteMany(); // the setup save scored WARM and planned one; only the later save counts here

    const later = await save({ phone: HOT.phone, timeline: "2 saal baad", notes: "abhi sirf dekh raha hoon" });
    expect(later.body).toMatchObject({ tier: "HOT", score: 80, stage: "HOT_HANDED_OFF" });

    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340001" }, include: { followUps: true, events: true } });
    expect(lead).toMatchObject({ stage: "HOT_HANDED_OFF", tier: "HOT", leadScore: 80 });
    expect(lead.followUps.filter((f) => f.kind === "warm_nurture")).toEqual([]);
    // The save itself scored lower (that's what was kept from moving the lead), and it's on the timeline.
    const saves = lead.events.filter((e) => e.type === "qual.saved").map((e) => e.payload as { tier: string; keptStage: boolean });
    expect(saves.at(-1)).toMatchObject({ keptStage: true });
    expect(saves.at(-1)?.tier).not.toBe("HOT");
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1);
  });

  it("booked visit: confirmation goes out (logged here), reminder planned before the visit", async () => {
    await save(HOT);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340001" }, include: { followUps: true, events: true } });
    expect(lead.visitSlot).not.toBeNull();
    const confirm = lead.events.find((e) => e.type === "template.logged" && (e.payload as { kind?: string }).kind === "visit_confirmation");
    expect(confirm).toBeDefined();
    const reminder = lead.followUps.find((f) => f.kind === "visit_reminder");
    expect(reminder?.status).toBe("PENDING");
    expect(reminder!.dueAt.getTime()).toBeLessThan(lead.visitSlot!.getTime());

    // Same slot again: no second confirmation.
    await save({ phone: HOT.phone, visit_slot: HOT.visit_slot });
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "template.logged" } })).toBe(1);
  });

  it("warm lead: nurture planned once, the worker sends it when due", async () => {
    const demo = env.FOLLOWUP_DEMO_MINUTES;
    Object.assign(env, { FOLLOWUP_DEMO_MINUTES: undefined }); // a local .env may set the demo timer
    onTestFinished(() => {
      Object.assign(env, { FOLLOWUP_DEMO_MINUTES: demo });
    });
    const warm = { phone: "+91 98123 40003", name: "Neha", budget: "85L", bhk: "2", locality: "Hinjewadi", timeline: "6 months", loan_status: "eligibility check chal raha", decision_maker: "self" };
    const res = await save(warm);
    expect(res.body.tier).toBe("WARM");
    await save({ phone: warm.phone, notes: "payment plan bhejo" });
    const rows = await prisma.followUp.findMany({ where: { lead: { phone: "+919812340003" } }, orderBy: { dueAt: "asc" } });
    // The nurture, and the "updates chahiye?" ask before the 7-day window closes.
    expect(rows.map((r) => [r.kind, r.status])).toEqual([
      ["warm_nurture", "PENDING"],
      ["updates_optin", "PENDING"],
    ]);

    // Day 4: the nurture (due after 72 h) is inside the 7-day window; the opt-in ask (day 6) is not due yet.
    expect(await sendDueFollowUps(new Date(Date.now() + 4 * 86_400_000))).toBe(1);
    const after = await prisma.followUp.findUniqueOrThrow({ where: { id: rows[0]!.id } });
    expect(after.status).toBe("LOGGED"); // no Kipps key in tests: written to the timeline, not sent
    expect(await sendDueFollowUps(new Date(Date.now() + 4 * 86_400_000))).toBe(0);
  });

  it("an unknown phone becomes a WhatsApp-inbound lead", async () => {
    const res = await save({ phone: "9812340002", timeline: "next year" });
    expect(res.body.tier).toBe("COLD");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340002" } });
    expect(lead.sources).toEqual(["whatsapp"]);
    expect(lead.consentSource).toBe("whatsapp:inbound");
  });

  it("broker → JUNK; STOP → OPTOUT, and OPTOUT sticks", async () => {
    const broker = await save({ phone: "9812340003", notes: "main broker hoon" });
    expect(broker.body).toMatchObject({ tier: "JUNK", stage: "JUNK" });

    await save({ phone: "9812340004", notes: "STOP" });
    const later = await save({ ...HOT, phone: "9812340004" });
    expect(later.body.stage).toBe("OPTOUT");
    // No rep is told, so the buyer must not hear "15 minute mein call karenge".
    expect(later.body.next).not.toContain("15 minute");
    expect(later.body.next).toContain("START");
    expect(await prisma.escalation.count({ where: { lead: { phone: "+919812340004" } } })).toBe(0);

    // "START" opens the lead again: the same answers now reach a rep.
    expect(await detectBuyerTaps(new Date(), async () => [{ phone: "919812340004", manual: false, messages: [{ role: "user", content: "START", at: new Date() }] }])).toBe(1);
    expect(await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340004" } })).toMatchObject({ stage: "CONTACTED", tier: null });
    const again = await save({ ...HOT, phone: "9812340004" });
    expect(again.body).toMatchObject({ tier: "HOT", stage: "VISIT_BOOKED" });
    await drain();
    expect(await prisma.escalation.count({ where: { lead: { phone: "+919812340004" } } })).toBe(1);
  });

  it("START is taken with the save that follows it, not a worker tick later", async () => {
    await save({ phone: "9812340014", notes: "STOP" });
    expect(await reopenIfRestarted("9812340014", async () => null)).toBe(false);
    expect((await save({ ...HOT, phone: "9812340014" })).body.stage).toBe("OPTOUT");
    expect(await reopenIfRestarted("9812340014", async () => { throw new Error("Kipps down"); })).toBe(false);
    expect(await reopenIfRestarted("9812340014", async () => new Date())).toBe(true);
    const again = await save({ ...HOT, phone: "9812340014" });
    expect(again.body).toMatchObject({ tier: "HOT", stage: "VISIT_BOOKED" });
    expect(await prisma.consentRecord.count({ where: { kind: "optin_again", lead: { phone: "+919812340014" } } })).toBe(1);
    // Not opted out: nothing to reopen, even with a START in the chat.
    expect(await reopenIfRestarted("9812340014", async () => new Date())).toBe(false);
  });

  it("STOP in the chat closes the lead on the next tick, and an older STOP does not undo a START", async () => {
    await save({ ...HOT, phone: "9812340016" });
    // The lead is older than the chat below: taps from before a lead was created are ignored.
    await prisma.lead.update({ where: { phone: "+919812340016" }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
    const now = Date.now();
    const chat = (...msgs: [string, number][]) => async () => [{ phone: "919812340016", manual: false, messages: msgs.map(([content, min]) => ({ role: "user", content, at: new Date(now - min * 60_000) })) }];
    const stage = async () => (await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340016" } })).stage;
    await detectBuyerTaps(new Date(), chat(["STOP", 10], ["START", 5]));
    expect(await stage()).toBe("VISIT_BOOKED");
    await detectBuyerTaps(new Date(), chat(["STOP", 10], ["START", 5], ["Mujhe msg mat karo ab", 1]));
    expect(await stage()).toBe("OPTOUT");
    expect(await prisma.consentRecord.count({ where: { kind: "optout", lead: { phone: "+919812340016" } } })).toBe(1);
  });

  it("after the rep called once, a handoff or a moved visit still reaches the rep; a price question does not", async () => {
    const lead = async () => prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340017" }, include: { escalations: true } });
    const ack = () => prisma.escalation.updateMany({ where: { lead: { phone: "+919812340017" } }, data: { status: "ACKED", ackedAt: new Date() } });
    await save({ ...HOT, phone: "9812340017" });
    await drain();
    await ack();
    await save({ ...HOT, phone: "9812340017", notes: "price poocha" });
    await drain();
    expect((await lead()).escalations).toHaveLength(1);

    await handOffToHuman((await lead()).id, "asked_human", "insaan se baat karni hai", "agent_line");
    expect((await lead()).escalations).toHaveLength(2);
    expect((await lead()).escalations.filter((e) => e.status === "PENDING")).toHaveLength(1);
    await ack();

    const day = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
    await save({ ...HOT, phone: "9812340017", visit_slot: `${day}T16:00:00+05:30` });
    await drain();
    expect((await lead()).escalations).toHaveLength(3);
  });

  it("a slot refused once is booked when the buyer asks for it again", async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const slot = async () => (await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340018" } })).visitSlot?.toISOString().slice(0, 10);
    await save({ ...HOT, phone: "9812340018", visit_slot: `${day(8)} 16:00` });
    await drain();
    await save({ phone: "9812340018", notes: "STOP" });
    const refused = await save({ ...HOT, phone: "9812340018", visit_slot: `${day(6)} 16:00` });
    expect(refused.body.stage).toBe("OPTOUT");
    expect(await reopenIfRestarted("9812340018", async () => new Date())).toBe(true);
    await save({ ...HOT, phone: "9812340018", visit_slot: `${day(6)} 16:00` });
    await drain();
    expect(await slot()).toBe(day(6));

    // A time the site is closed, said twice: refused twice, never "already booked".
    for (const _ of [1, 2]) expect((await save({ phone: "9812340018", visit_slot: `${day(7)} 03:00` })).body.next).toContain("visit NOT booked");
    expect(await slot()).toBe(day(6));
  });

  it("a visit saved before the STOP watch ran is refused when the chat already has the STOP", async () => {
    // 22 Dec live: STOP, then "Visit Monday 4pm kar do" 30 s later; the save came 3 s before the watch, so the visit
    // was booked, Riya said "Slot note kar liya" and the rep got a card for a buyer who had opted out.
    await save({ ...HOT, phone: "9812340021", visit_slot: undefined, lead_status: "Warm" });
    const saved = env.KIPPS_WHATSAPP_AGENT_ID;
    env.KIPPS_WHATSAPP_AGENT_ID = "agent-1";
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const stop = vi.spyOn(kipps, "buyerStopAt").mockResolvedValue(new Date(Date.now() - 30_000));
    const upsert = vi.spyOn(kipps, "upsertContact").mockResolvedValue({ action: "updated", contactId: "c-1" } as never);
    onTestFinished(() => {
      env.KIPPS_WHATSAPP_AGENT_ID = saved;
      configured.mockRestore();
      stop.mockRestore();
      upsert.mockRestore();
    });
    const res = await save({ ...HOT, phone: "9812340021" });
    expect(res.body.stage).toBe("OPTOUT");
    expect(res.body.next).toContain("said STOP earlier");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340021" }, include: { escalations: true, followUps: true } });
    expect(lead.visitSlot).toBeNull();
    expect(lead.escalations).toHaveLength(0);
    expect(lead.followUps.filter((f) => f.kind.startsWith("visit_"))).toHaveLength(0);
    expect(await prisma.consentRecord.count({ where: { kind: "optout", leadId: lead.id } })).toBe(1);
  });

  it("a save with no visit or call does not ask Kipps about a STOP", async () => {
    const stop = vi.spyOn(kipps, "buyerStopAt");
    onTestFinished(() => stop.mockRestore());
    await save({ phone: "9812340022", name: "Neha", budget: "80 lakh" });
    expect(stop).not.toHaveBeenCalled();
  });

  it("Riya's own optout save is on the consent log", async () => {
    await save({ phone: "9812340019", notes: "STOP" });
    await drain();
    expect(await prisma.consentRecord.count({ where: { kind: "optout", lead: { phone: "+919812340019" } } })).toBe(1);
    expect(await prisma.event.count({ where: { type: "lead.optout", lead: { phone: "+919812340019" } } })).toBe(1);
  });

  it("START counts only after the STOP that closed the lead", async () => {
    await save({ phone: "9812340020", notes: "STOP" });
    await drain();
    let since: Date | undefined;
    await reopenIfRestarted("9812340020", async (_phone, after) => ((since = after), null));
    expect(Date.now() - since!.getTime()).toBeLessThan(60_000);
  });

  it("asking the price of a 4 BHK we don't have does not change what the buyer wants", async () => {
    await save({ phone: "9812340021", bhk: "3 BHK", budget: "1 Cr" });
    await save({ phone: "9812340021", bhk: "4 BHK", wants_cost_sheet: true });
    const bhk = async () => (await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340021" } })).bhk;
    expect(await bhk()).toBe("3 BHK");
    await save({ phone: "9812340021", bhk: "2 BHK" });
    expect(await bhk()).toBe("2 BHK");
  });

  it("a timeline we can't read does not wipe the one the buyer gave", async () => {
    await save({ ...HOT, phone: "9812340022", timeline: "2 months" });
    const before = (await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340022" } })).leadScore;
    const res = await save({ phone: "9812340022", timeline: "not specified", loan_status: "not shared" });
    expect(res.body.score).toBe(before);
    expect((await save({ phone: "9812340022", timeline: "bas price dekh raha hoon" })).body.score).toBeLessThan(before!);
  });

  it("a zero salary is an answer: the income saved earlier is not used", async () => {
    await save({ phone: "9812340015", budget: "1 Cr", monthly_income: "1.5 lakh", savings: "20 lakh" });
    const res = await save({ phone: "9812340015", monthly_income: "0" });
    expect(res.body.loan_check).toContain("Co-applicant");
    expect(await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340015" } })).toMatchObject({ monthlyIncome: 0 });
  });

  it("bad payloads: 400 without a phone, 422 for a junk number", async () => {
    expect((await save({ budget: "1 Cr" })).status).toBe(400);
    expect((await save({ phone: "123456" })).status).toBe(422);
  });

  it("rep ack over WhatsApp closes the escalation", async () => {
    await save(HOT);
    const res = await request(app).post("/hooks/kipps/rep-ack").set(HOOK).send({ rep_phone: "98000 00101" });
    expect(res.body).toMatchObject({ ok: true, already: false });
    const esc = await prisma.escalation.findFirstOrThrow();
    expect(esc.status).toBe("ACKED");
    expect(esc.ackedAt).not.toBeNull();
  });

  it("rep taps Call kar liya and Riya skips rep_ack: the worker acks from the chat, once, and no timeout call", async () => {
    const before = new Date(Date.now() - 60_000);
    await save(HOT);
    const after = (ms: number) => new Date(Date.now() + ms);
    const rep = "919800000101";
    // A tap from before this card opened is for an older card: it must not close this one.
    const old = async () => [{ phone: rep, manual: false, messages: [{ role: "user", content: "Button: Call kar liya", at: before }] }];
    expect(await detectRepAcks(new Date(), old)).toBe(0);
    expect((await prisma.escalation.findFirstOrThrow()).status).toBe("PENDING");

    const tap = after(1000);
    const chats = async () => [
      { phone: rep, manual: false, messages: [
        { role: "user", content: "Button: Call kar liya", at: tap },
        { role: "assistant", content: "Thanks, note kar liya ✅", at: after(2000) },
      ] },
    ];
    expect(await detectRepAcks(after(5000), chats)).toBe(1);
    const esc = await prisma.escalation.findFirstOrThrow();
    expect(esc.status).toBe("ACKED");
    expect(await prisma.event.count({ where: { type: "escalation.acked" } })).toBe(1);

    // The next tick sees the same tap: nothing new. Nor does the timeout fire a call.
    expect(await detectRepAcks(after(10_000), chats)).toBe(0);
    expect(await escalateDue(new Date(Date.now() + 16 * 60_000))).toBe(0);
    expect(await prisma.event.count({ where: { type: { startsWith: "call." } } })).toBe(0);
  });

  it("handoff: new buyer gets a lead, a timeline event and a rep card with the reason; OPTOUT gets no card", async () => {
    const res = await request(app).post("/hooks/kipps/handoff").set(HOOK).send({ phone: "98123 40009", reason: "rate kam karo" });
    await drain();
    expect(res.body).toMatchObject({ ok: true, reason: "negotiation" });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340009" }, include: { events: true, escalations: true } });
    expect(lead.events.map((e) => e.type)).toEqual(expect.arrayContaining(["lead.created", "human.handoff", "escalation.opened"]));
    expect(lead.escalations).toHaveLength(1);
    const card = lead.events.find((e) => e.type === "card.logged")?.payload as { card?: { why?: string } } | undefined;
    expect(card?.card?.why).toBe("Buyer wants to negotiate price: rate kam karo");

    // A second handoff for the same buyer keeps the open escalation.
    await request(app).post("/hooks/kipps/handoff").set(HOOK).send({ phone: "9812340009", reason: "asked_human" });
    await drain();
    expect(await prisma.escalation.count({ where: { leadId: lead.id } })).toBe(1);

    await save({ phone: "9812340010", notes: "STOP" });
    await request(app).post("/hooks/kipps/handoff").set(HOOK).send({ phone: "9812340010", reason: "angry" });
    await drain();
    expect(await prisma.escalation.count({ where: { lead: { phone: "+919812340010" } } })).toBe(0);

    expect((await request(app).post("/hooks/kipps/handoff").set(HOOK).send({ phone: "12" })).status).toBe(422);
  });

  it("handoff from Riya's line: handed over once, the hook after it does not repeat it, old lines are ignored", async () => {
    const now = new Date();
    const ago = (min: number) => new Date(now.getTime() - min * 60_000);
    const LINE = "Main hamare property expert ko jod rahi hoon, woh isi chat mein jaldi reply karenge.";
    const chats = async () => [
      { phone: "919812340011", manual: false, messages: [
        { role: "user", content: "Mujhe kisi insaan se baat karni hai", at: ago(2) },
        { role: "assistant", content: LINE, at: ago(1) },
      ] },
      { phone: "919812340012", manual: false, messages: [{ role: "assistant", content: LINE, at: ago(180) }] },
    ];

    expect(await detectHandoffs(now, chats)).toBe(1);
    await drain();
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340011" }, include: { events: true, escalations: true } });
    const handoffs = lead.events.filter((e) => e.type === "human.handoff");
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]?.payload).toMatchObject({ reason: "asked_human", note: "Mujhe kisi insaan se baat karni hai", source: "agent_line" });
    expect(lead.escalations).toHaveLength(1);

    // The next worker tick sees the same line: nothing new.
    expect(await detectHandoffs(now, chats)).toBe(0);
    // Kipps finally calls notify_handoff for the same handoff: already done.
    await request(app).post("/hooks/kipps/handoff").set(HOOK).send({ phone: "9812340011", reason: "asked_human" });
    await drain();
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "human.handoff" } })).toBe(1);

    // A 3-hour-old line from another chat is not acted on.
    expect(await prisma.lead.findUnique({ where: { phone: "+919812340012" } })).toBeNull();
  });

  it("the buyer asks for a person and Riya never says her line: handed over once from the buyer's words", async () => {
    const now = new Date();
    const ago = (min: number) => new Date(now.getTime() - min * 60_000);
    const chats = async () => [
      { phone: "919812340021", manual: false, messages: [
        { role: "user", content: "kisi human se connect karo please", at: ago(5) },
        { role: "assistant", content: "Ji bilkul, aapko kya jaanna hai?", at: ago(5) },
      ] },
    ];
    expect(await detectHandoffs(now, chats)).toBe(1);
    await drain();
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812340021" }, include: { events: true, escalations: true } });
    expect(lead.events.find((e) => e.type === "human.handoff")?.payload).toMatchObject({ reason: "asked_human", source: "buyer_words" });
    expect(lead.escalations).toHaveLength(1);

    // Asking again while waiting doesn't send the rep a second card.
    const again = async () => [
      { phone: "919812340021", manual: false, messages: [{ role: "user", content: "insaan se baat kab hogi?", at: ago(4) }] },
    ];
    expect(await detectHandoffs(now, again)).toBe(0);
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "human.handoff" } })).toBe(1);
  });

  it("rep ack with two buyers waiting: asks which one instead of guessing, then takes the last 4 digits", async () => {
    await save(HOT);
    await save({ ...HOT, phone: "+91 98123 40031", name: "Meera" });
    expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(2);

    const ask = await request(app).post("/hooks/kipps/rep-ack").set(HOOK).send({ rep_phone: "98000 00101" });
    expect(ask.status).toBe(409);
    expect(ask.body).toMatchObject({ ok: false, error: "which_lead" });
    expect(ask.body.leads).toEqual(expect.arrayContaining([{ name: "Rahul", phoneEnd: "0001" }, { name: "Meera", phoneEnd: "0031" }]));
    expect(await prisma.escalation.count({ where: { status: "ACKED" } })).toBe(0);

    const ok = await request(app).post("/hooks/kipps/rep-ack").set(HOOK).send({ rep_phone: "98000 00101", lead_phone: "0031" });
    expect(ok.body).toMatchObject({ ok: true, already: false });
    const acked = await prisma.escalation.findFirstOrThrow({ where: { status: "ACKED" }, include: { lead: true } });
    expect(acked.lead.phone).toBe("+919812340031");
  });

  it("timeout for a lead that opted out meanwhile: no call to the buyer and no backup card", async () => {
    await save(HOT);
    await prisma.lead.update({ where: { phone: "+919812340001" }, data: { stage: "OPTOUT" } });
    expect(await escalateDue(new Date(Date.now() + 16 * 60_000))).toBe(1);
    expect(await prisma.escalation.count()).toBe(1);
    expect(await prisma.event.count({ where: { type: { startsWith: "call." } } })).toBe(0);
    const timeout = await prisma.event.findFirstOrThrow({ where: { type: "escalation.timeout" } });
    expect(timeout.payload).toMatchObject({ backupSkipped: "closed" });
  });

  it("call queue: one row per buyer, gone once anyone called, and gone after STOP", async () => {
    const queue = async () => (await request(app).get("/api/escalations").set(SERVER)).body.escalations as { id: string; rep: { isBackup: boolean } }[];
    await save(HOT);
    await drain();
    await escalateDue(new Date(Date.now() + 16 * 60_000)); // Asha's card timed out, the backup has it
    const rows = await queue();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.rep.isBackup).toBe(true);
    await request(app).post(`/api/escalations/${rows[0]!.id}/ack`).set(SERVER);
    expect(await queue()).toHaveLength(0);

    await save({ ...HOT, phone: "9812340055" });
    await drain();
    expect(await queue()).toHaveLength(1);
    await save({ phone: "9812340055", notes: "STOP" });
    expect(await queue()).toHaveLength(0);
  });

  it("no rep acks at night: the call offer waits for 9 am, and is dropped if a rep calls first", async () => {
    const saved = { start: env.CALL_START_HOUR, end: env.CALL_END_HOUR };
    Object.assign(env, { CALL_START_HOUR: 9, CALL_END_HOUR: 21 });
    try {
      await save(HOT);
      await prisma.escalation.updateMany({ data: { dueAt: new Date("2026-12-16T21:00:00+05:30") } });
      const night = new Date("2026-12-16T22:30:00+05:30");
      const morning = new Date("2026-12-17T09:00:00+05:30");

      expect(await escalateDue(night)).toBe(1);
      const held = await prisma.followUp.findFirstOrThrow({ where: { kind: "no_ack_call" } });
      expect(held).toMatchObject({ status: "PENDING", dueAt: morning });
      expect(await prisma.event.count({ where: { type: "call.deferred" } })).toBe(1);

      // Not yet at 8:59; at 9:00 the buyer is asked whether they want a call (never called unasked).
      const noAckLogged = () => prisma.event.count({ where: { type: "call.offered", payload: { path: ["via"], equals: "rep_no_ack" } } });
      await sendDueFollowUps(new Date(morning.getTime() - 60_000));
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: held.id } })).toMatchObject({ status: "PENDING" });
      expect(await noAckLogged()).toBe(0);
      await sendDueFollowUps(morning);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: held.id } })).toMatchObject({ status: "LOGGED" });
      expect(await noAckLogged()).toBe(1);

      // Another night: the backup rep acks before morning, so no call.
      await prisma.followUp.update({ where: { id: held.id }, data: { status: "PENDING", dueAt: morning, createdAt: night } });
      await prisma.escalation.updateMany({ where: { status: "PENDING" }, data: { status: "ACKED", ackedAt: new Date(night.getTime() + 60_000) } });
      await sendDueFollowUps(morning);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: held.id } })).toMatchObject({ status: "SKIPPED", error: "rep_acked" });
      expect(await noAckLogged()).toBe(1);
    } finally {
      Object.assign(env, { CALL_START_HOUR: saved.start, CALL_END_HOUR: saved.end });
    }
  });

  it("rep card send fails: the backup rep and the buyer call come 2 minutes later, not 15", async () => {
    const saved = { agent: env.KIPPS_WHATSAPP_AGENT_ID, card: env.KIPPS_REP_CARD_TEMPLATE };
    Object.assign(env, { KIPPS_WHATSAPP_AGENT_ID: "agent-1", KIPPS_REP_CARD_TEMPLATE: "rep_lead_assigned" });
    const send = vi.spyOn(kipps, "sendTemplate").mockRejectedValue(new Error("131049: not delivered to maintain healthy ecosystem engagement"));
    try {
      const t0 = Date.now();
      await save(HOT);
      const esc = await prisma.escalation.findFirstOrThrow();
      expect(esc.dueAt.getTime() - t0).toBeLessThan(3 * 60_000);
      expect(esc.dueAt.getTime() - t0).toBeGreaterThan(60_000);
      const types = (await prisma.event.findMany({ where: { leadId: esc.leadId } })).map((e) => e.type);
      expect(types).toEqual(expect.arrayContaining(["card.failed", "escalation.fast_tracked"]));

      expect(await escalateDue(new Date(t0 + 2 * 60_000 + 5_000))).toBe(1);
      expect(await prisma.escalation.count({ where: { status: "PENDING" } })).toBe(1); // the backup rep's
      expect(await prisma.event.count({ where: { type: { startsWith: "call." }, payload: { path: ["via"], equals: "rep_no_ack" } } })).toBe(1);
    } finally {
      send.mockRestore();
      Object.assign(env, { KIPPS_WHATSAPP_AGENT_ID: saved.agent, KIPPS_REP_CARD_TEMPLATE: saved.card });
    }
  });

  it("Meta drops the rep card later: the delivery check brings the backup step forward, once", async () => {
    await save(HOT);
    const esc = await prisma.escalation.findFirstOrThrow();
    await prisma.event.create({
      data: { leadId: esc.leadId, type: "card.sent", payload: { escalationId: esc.id, messageId: "wamid-1", sentTo: "+919800000101" } },
    });
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const read = vi.spyOn(kipps, "recentMessages").mockResolvedValue([
      { messageId: "wamid-1", status: "failed", error: { code: 131049, title: "Not delivered" } } as never,
    ]);
    try {
      const now = new Date();
      expect(await checkDeliveries(now)).toBe(1);
      const moved = await prisma.escalation.findUniqueOrThrow({ where: { id: esc.id } });
      expect(moved.dueAt).toEqual(new Date(now.getTime() + 2 * 60_000));
      expect(await prisma.event.count({ where: { type: "card.undelivered" } })).toBe(1);
      expect(await prisma.event.count({ where: { type: "escalation.fast_tracked" } })).toBe(1);
      // Already due soon, or no longer PENDING: nothing moves again.
      expect(await cardNotReceived(esc.id, "again", now)).toBe(false);
    } finally {
      configured.mockRestore();
      read.mockRestore();
    }
  });

  it("web ack: signed token works, a forged one does not", async () => {
    await save(HOT);
    const esc = await prisma.escalation.findFirstOrThrow();

    const forged = await request(app).post("/api/ack").set(SERVER).send({ token: `${esc.id}.AAAAAAAAAAAAAAAAAAAAAAAA` });
    expect(forged.status).toBe(404);

    const view = await request(app).get(`/api/ack/${ackToken(esc.id)}`).set(SERVER);
    expect(view.body).toMatchObject({ status: "PENDING", rep: "Asha", lead: { firstName: "Rahul" } });

    const ok = await request(app).post("/api/ack").set(SERVER).send({ token: ackToken(esc.id) });
    expect(ok.body).toMatchObject({ ok: true, leadName: "Rahul" });
    const twice = await request(app).post("/api/ack").set(SERVER).send({ token: ackToken(esc.id) });
    expect(twice.body.already).toBe(true);
  });

  it("no ack by dueAt: the worker escalates once to the backup rep and offers the buyer a call once", async () => {
    await save(HOT);
    const later = new Date(Date.now() + 16 * 60_000);

    expect(await escalateDue(later)).toBe(1);
    expect(await escalateDue(later)).toBe(0); // the backup's row is not due yet

    const rows = await prisma.escalation.findMany({ include: { rep: true }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.rep.name, r.status])).toEqual([
      ["Asha", "ESCALATED"],
      ["Bharat", "PENDING"],
    ]);

    // No rep called in time: the buyer gets call_offer (logged here, no template in tests), never an unasked call.
    const noAckCalls = () => prisma.event.count({ where: { type: { startsWith: "call." }, payload: { path: ["via"], equals: "rep_no_ack" } } });
    expect(await noAckCalls()).toBe(1);

    // The backup's own timeout ends the chain, and does not call the buyer again.
    expect(await escalateDue(new Date(Date.now() + 40 * 60_000))).toBe(1);
    expect(await prisma.escalation.count()).toBe(2);
    expect(await noAckCalls()).toBe(1);
  });

  it("GET /api/stats/funnel counts the funnel", async () => {
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812340001", source: "99acres" });
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812340001", source: "magicbricks" });
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9999999999", source: "meta" });
    await save(HOT);

    const res = await request(app).get("/api/stats/funnel").set(SERVER);
    expect(res.status).toBe(200);
    const f = Object.fromEntries(res.body.funnel.map((s: { key: string; value: number }) => [s.key, s.value]));
    expect(f).toMatchObject({ enquiries: 3, unique: 2, real: 1, hot: 1 });
    expect(res.body.duplicatesMerged).toBe(1);
    expect(res.body.junkBySource).toEqual(expect.arrayContaining([expect.objectContaining({ source: "meta", junk: 1 })]));
    expect(res.body.escalations.pending).toBe(1);
  });
});
