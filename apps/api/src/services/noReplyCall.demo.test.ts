// startNoReplyCall with DEMO_CALL_TO set: the call and its pre-call notice ring the demo phone, never the
// buyer's. Prisma and the Kipps client are mocked: no DB, no network, no credits.
import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused",
  KIPPS_VOICEBOT_ID: "voicebot-1",
  KIPPS_WHATSAPP_AGENT_ID: "agent-1",
  KIPPS_PRECALL_TEMPLATE: "precall_notice",
  DEMO_CALL_TO: "98123 99999",
});

const db = vi.hoisted(() => ({ event: { create: vi.fn(async () => ({})) } }));
const k = vi.hoisted(() => ({
  isConfigured: () => true,
  phoneCall: vi.fn(async () => ({ id: "call-1" })),
  sendTemplate: vi.fn(async () => ({ messageId: "m-1" })),
  buyerStopAt: vi.fn(async () => null),
}));

vi.mock("../lib/prisma.js", () => ({ prisma: db }));
vi.mock("../lib/kipps.js", async (orig) => ({ ...(await orig<typeof import("../lib/kipps.js")>()), kipps: k }));

const { startNoReplyCall, demoCallTo } = await import("./followUpService.js");
const { env } = await import("../env.js");

const lead = {
  id: "lead-1",
  phone: "+919812345678",
  firstName: "Rahul",
  stage: "CONTACTED",
  isSimulated: false,
  consentAt: new Date(),
} as Parameters<typeof startNoReplyCall>[0];

beforeEach(() => vi.clearAllMocks());

describe("startNoReplyCall with DEMO_CALL_TO", () => {
  it("normalises the demo number", () => {
    expect(demoCallTo()).toBe("+919812399999");
  });

  it("calls the demo phone and sends the pre-call notice there, not to the buyer", async () => {
    const r = await startNoReplyCall(lead, "rep_no_ack");
    expect(r).toMatchObject({ outcome: "started", precall: "sent" });
    expect(k.phoneCall).toHaveBeenCalledWith("+919812399999", "Rahul");
    expect(k.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ to: "+919812399999", templateName: "precall_notice" }));
    expect(JSON.stringify(k.sendTemplate.mock.calls)).not.toContain(lead.phone);
  });

  it("a simulated lead can be called in the demo (it rings your phone); opted-out still cannot", async () => {
    expect((await startNoReplyCall({ ...lead, isSimulated: true, consentAt: null }, "demo")).outcome).toBe("started");
    expect((await startNoReplyCall({ ...lead, stage: "OPTOUT" }, "demo")).outcome).toBe("not_callable");
  });

  it("rings the demo phone at night too: calling hours protect buyers, and it's your own phone", async () => {
    const saved = { start: env.CALL_START_HOUR, end: env.CALL_END_HOUR };
    Object.assign(env, { CALL_START_HOUR: 9, CALL_END_HOUR: 21 });
    try {
      expect((await startNoReplyCall(lead, "rep_no_ack", new Date("2026-12-16T23:00:00+05:30"))).outcome).toBe("started");
    } finally {
      Object.assign(env, { CALL_START_HOUR: saved.start, CALL_END_HOUR: saved.end });
    }
  });
});
