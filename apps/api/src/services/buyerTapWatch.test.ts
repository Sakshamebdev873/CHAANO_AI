import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { KippsChat } from "../lib/kipps.js";
import { prisma } from "../lib/prisma.js";
import { buyerTapsInChats, detectBuyerTaps, noteAgentErrors } from "./buyerTapWatch.js";

const NOW = new Date("2026-12-17T12:00:00Z");

function chat(phone: string, messages: Array<[role: string, content: string, iso: string]>): KippsChat {
  return { phone, manual: false, messages: messages.map(([role, content, iso]) => ({ role, content, at: new Date(iso) })) };
}

describe("buyerTapsInChats", () => {
  it("keeps recent user taps, oldest first; drops old taps and assistant messages", () => {
    const taps = buyerTapsInChats(
      [
        chat("919812340001", [
          ["user", "Button: Pahunch gaya", "2026-12-17T11:50:00Z"],
          ["assistant", "Button: Pahunch gaya", "2026-12-17T11:51:00Z"],
          ["user", "Button: Haan, call karo", "2026-12-17T08:59:00Z"], // 3 h old
        ]),
        chat("919812340002", [["user", "Button: Theek thi", "2026-12-17T11:40:00Z"]]),
      ],
      NOW,
    );
    expect(taps).toEqual([
      { phone: "+919812340002", tap: "feedback_ok", at: new Date("2026-12-17T11:40:00Z") },
      { phone: "+919812340001", tap: "arrived", at: new Date("2026-12-17T11:50:00Z") },
    ]);
  });
});

const run = process.env.DB_TESTS === "1";

describe.skipIf(!run)("detectBuyerTaps (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.consentRecord.deleteMany();
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.rep.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("Riya's Kipps error reply goes on the lead's timeline once; old ones and simulated leads are ignored", async () => {
    const lead = await prisma.lead.create({ data: { phone: "+919812340021" } });
    await prisma.lead.create({ data: { phone: "+919812340022", isSimulated: true } });
    const err = "Sorry, we couldn't process your request due to a technical error. Please try again later.";
    const chats = [
      chat("919812340021", [
        ["user", "Hi, 3 BHK ka price kya hai?", "2026-12-17T11:50:00Z"],
        ["assistant", err, "2026-12-17T11:50:04Z"],
        ["assistant", err, "2026-12-17T08:00:00Z"], // 4 h old
        ["user", err, "2026-12-17T11:51:00Z"], // the buyer pasting it is not Riya failing
      ]),
      chat("919812340022", [["assistant", err, "2026-12-17T11:52:00Z"]]),
    ];
    expect(await noteAgentErrors(chats, NOW)).toBe(1);
    expect(await noteAgentErrors(chats, NOW)).toBe(0);
    const e = await prisma.event.findMany({ where: { type: "riya.error" } });
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ leadId: lead.id, payload: { at: "2026-12-17T11:50:04.000Z" } });
  });

  it("handles the same tap once, even when read on two ticks", async () => {
    const lead = await prisma.lead.create({ data: { phone: "+919812340011", createdAt: new Date("2026-12-17T11:00:00Z") } });
    const chats = [chat("919812340011", [["user", "Button: Nahi, abhi nahi", "2026-12-17T11:55:00Z"]])];
    expect(await detectBuyerTaps(NOW, async () => chats)).toBe(1);
    expect(await detectBuyerTaps(NOW, async () => chats)).toBe(0);
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "buyer.tap" } })).toBe(1);
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after.lastInboundAt?.toISOString()).toBe("2026-12-17T11:55:00.000Z");
  });

  it("ignores taps from a rep, an unknown number and a simulated lead", async () => {
    await prisma.rep.create({ data: { name: "Asha", phone: "+919800000101" } });
    await prisma.lead.create({ data: { phone: "+919800000101" } }); // the rep is also a lead row
    await prisma.lead.create({ data: { phone: "+919812340012", isSimulated: true } });
    const chats = [
      chat("919800000101", [["user", "Button: Pahunch gaya", "2026-12-17T11:55:00Z"]]),
      chat("919812349999", [["user", "Button: Pahunch gaya", "2026-12-17T11:55:00Z"]]),
      chat("919812340012", [["user", "Button: Pahunch gaya", "2026-12-17T11:55:00Z"]]),
    ];
    expect(await detectBuyerTaps(NOW, async () => chats)).toBe(0);
    expect(await prisma.event.count({ where: { type: "buyer.tap" } })).toBe(0);
  });

  it("ignores a tap from before the lead was created (an old chat with the same number)", async () => {
    await prisma.lead.create({ data: { phone: "+919812340013", createdAt: new Date("2026-12-17T11:58:00Z") } });
    const chats = [chat("919812340013", [["user", "Button: Haan, call karo", "2026-12-17T11:55:00Z"]])];
    expect(await detectBuyerTaps(NOW, async () => chats)).toBe(0);
    expect(await prisma.event.count({ where: { type: "buyer.tap" } })).toBe(0);
  });
});
