// AI calls only on the buyer's request, against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { env } from "../env.js";
import { drain } from "../lib/background.js";
import { kipps } from "../lib/kipps.js";
import { prisma } from "../lib/prisma.js";
import { sendDueFollowUps } from "./followUpService.js";
import { handleTap } from "./tapHandlers.js";

const run = process.env.DB_TESTS === "1";

async function wipe() {
  await prisma.consentRecord.deleteMany();
  await prisma.followUp.deleteMany();
  await prisma.escalation.deleteMany();
  await prisma.qualification.deleteMany();
  await prisma.event.deleteMany();
  await prisma.enquiry.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.rep.deleteMany();
}

describe.skipIf(!run)("call only on request (db)", { timeout: 30_000 }, () => {
  beforeEach(wipe);
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const lead = () =>
    prisma.lead.create({ data: { phone: "+919812341001", firstName: "Asha", stage: "CONTACTED", consentAt: new Date(), consentSource: "form:opt-in" } });
  const types = async (leadId: string) => (await prisma.event.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } })).map((e) => e.type);

  it.each(["call_offer", "no_reply_call"])("a due %s row for a buyer who never replied offers a call, never calls", async (kind) => {
    const l = await lead();
    await prisma.followUp.create({ data: { leadId: l.id, kind, dueAt: new Date(Date.now() - 1000) } });
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const last = vi.spyOn(kipps, "lastBuyerMessageAt").mockResolvedValue(null);
    try {
      expect(await sendDueFollowUps()).toBe(1);
    } finally {
      configured.mockRestore();
      last.mockRestore();
    }
    const t = await types(l.id);
    expect(t).toContain("call.offered");
    expect(t.filter((x) => x.startsWith("call.") && x !== "call.offered")).toEqual([]);
    const logged = await prisma.event.findFirstOrThrow({ where: { leadId: l.id, type: "template.logged" } });
    expect(logged.payload).toMatchObject({ kind: "call_offer", params: ["Asha", env.PROJECT_NAME] });
  });

  it("Kipps can't be read: tried again in 5 minutes, dropped only after the third failure", async () => {
    const l = await lead();
    const row = await prisma.followUp.create({ data: { leadId: l.id, kind: "call_offer", dueAt: new Date(Date.now() - 1000) } });
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const last = vi.spyOn(kipps, "lastBuyerMessageAt").mockRejectedValue(new Error("Kipps request failed: timeout"));
    try {
      const now = new Date();
      expect(await sendDueFollowUps(now)).toBe(0);
      let f = await prisma.followUp.findUniqueOrThrow({ where: { id: row.id } });
      expect(f).toMatchObject({ status: "PENDING", error: "reply_check_retry:1" });
      expect(f.dueAt.getTime() - now.getTime()).toBe(5 * 60_000);

      await sendDueFollowUps(new Date(now.getTime() + 6 * 60_000));
      f = await prisma.followUp.findUniqueOrThrow({ where: { id: row.id } });
      expect(f).toMatchObject({ status: "PENDING", error: "reply_check_retry:2" });

      await sendDueFollowUps(new Date(now.getTime() + 12 * 60_000));
      f = await prisma.followUp.findUniqueOrThrow({ where: { id: row.id } });
      expect(f).toMatchObject({ status: "SKIPPED", error: "reply_check_failed" });
    } finally {
      configured.mockRestore();
      last.mockRestore();
    }
    const t = await types(l.id);
    expect(t.filter((x) => x === "followup.delayed")).toHaveLength(2);
    expect(t).not.toContain("call.offered");
  });

  it("Kipps fails once, then reads fine: the offer still goes", async () => {
    const l = await lead();
    const row = await prisma.followUp.create({ data: { leadId: l.id, kind: "call_offer", dueAt: new Date(Date.now() - 1000) } });
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const last = vi.spyOn(kipps, "lastBuyerMessageAt").mockRejectedValueOnce(new Error("timeout")).mockResolvedValue(null);
    try {
      const now = new Date();
      expect(await sendDueFollowUps(now)).toBe(0);
      expect(await sendDueFollowUps(new Date(now.getTime() + 6 * 60_000))).toBe(1);
    } finally {
      configured.mockRestore();
      last.mockRestore();
    }
    expect(await types(l.id)).toContain("call.offered");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: row.id } })).error).toBeNull();
  });

  it("a tap on our own timeline counts as a reply: no offer, Kipps not even asked", async () => {
    const l = await lead();
    await prisma.followUp.create({ data: { leadId: l.id, kind: "call_offer", dueAt: new Date(Date.now() - 1000) } });
    await prisma.event.create({ data: { leadId: l.id, type: "buyer.tap", payload: { tap: "details" } } });
    const configured = vi.spyOn(kipps, "isConfigured").mockReturnValue(true);
    const last = vi.spyOn(kipps, "lastBuyerMessageAt").mockResolvedValue(null);
    try {
      expect(await sendDueFollowUps()).toBe(0);
      expect(last).not.toHaveBeenCalled();
    } finally {
      configured.mockRestore();
      last.mockRestore();
    }
    const skipped = await prisma.event.findFirstOrThrow({ where: { leadId: l.id, type: "followup.skipped" } });
    expect(skipped.payload).toMatchObject({ kind: "call_offer", reason: "buyer_replied" });
  });

  it("the buyer taps 'Haan, call karo': consent logged, the call goes (logged: no voicebot in tests)", async () => {
    const l = await lead();
    await handleTap(l, "call_me", new Date());
    const call = await prisma.event.findFirstOrThrow({ where: { leadId: l.id, type: "call.logged" } });
    expect(call.payload).toMatchObject({ via: "buyer_tap" });
    expect(await prisma.consentRecord.count({ where: { leadId: l.id, kind: "call_request", source: "buyer_tap" } })).toBe(1);
    // The same request reported again (Riya's save) within minutes: no second call.
    await handleTap(l, "call_me", new Date());
    expect(await prisma.event.count({ where: { leadId: l.id, type: "call.logged" } })).toBe(1);
  });

  it("'WhatsApp pe hi theek': no call, declined on the timeline", async () => {
    const l = await lead();
    await handleTap(l, "no_call", new Date());
    expect(await types(l.id)).toEqual(["call.declined"]);
  });

  it("asked at night: held until 9 am as a requested_call", async () => {
    const saved = { start: env.CALL_START_HOUR, end: env.CALL_END_HOUR };
    Object.assign(env, { CALL_START_HOUR: 9, CALL_END_HOUR: 21 });
    try {
      const l = await lead();
      const night = new Date("2026-12-17T23:00:00+05:30");
      const { callOnRequest } = await import("./followUpService.js");
      expect(await callOnRequest(l, "buyer_tap", night)).toBe("deferred");
      const held = await prisma.followUp.findFirstOrThrow({ where: { leadId: l.id, kind: "requested_call" } });
      expect(held.dueAt).toEqual(new Date("2026-12-18T09:00:00+05:30"));
      await sendDueFollowUps(new Date("2026-12-18T09:00:00+05:30"));
      expect(await prisma.event.count({ where: { leadId: l.id, type: "call.logged", payload: { path: ["via"], equals: "buyer_tap" } } })).toBe(1);
    } finally {
      Object.assign(env, { CALL_START_HOUR: saved.start, CALL_END_HOUR: saved.end });
    }
  });

  it("Riya saves call_request=true: the hook says so and the call follows", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/hooks/kipps/qualification")
      .set({ "X-Chhaano-Secret": "test-secret" })
      .send({ phone: "+91 98123 41002", name: "Ravi", call_request: true });
    expect(res.status).toBe(200);
    expect(res.body.call).toBe("calling now");
    expect(res.body.next).toContain("abhi aapko call karegi");
    await drain();
    const l = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812341002" } });
    expect(await prisma.event.count({ where: { leadId: l.id, type: "call.logged", payload: { path: ["via"], equals: "chat_request" } } })).toBe(1);
    expect(await prisma.consentRecord.count({ where: { leadId: l.id, kind: "call_request" } })).toBe(1);
  });
});
