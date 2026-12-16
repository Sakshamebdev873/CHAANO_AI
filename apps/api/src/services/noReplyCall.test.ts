// startNoReplyCall with Prisma and the Kipps client mocked: no DB, no network, no credits.
// The buyer must never get "we're calling you" when the call never starts.
import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused",
  KIPPS_VOICEBOT_ID: "voicebot-1",
  KIPPS_WHATSAPP_AGENT_ID: "agent-1",
  KIPPS_PRECALL_TEMPLATE: "precall_notice",
});

const db = vi.hoisted(() => ({ event: { create: vi.fn(async () => ({})) } }));
const k = vi.hoisted(() => ({
  isConfigured: () => true,
  phoneCall: vi.fn(),
  sendTemplate: vi.fn(async () => ({ messageId: "m-1" })),
}));

vi.mock("../lib/prisma.js", () => ({ prisma: db }));
vi.mock("../lib/kipps.js", async (orig) => ({ ...(await orig<typeof import("../lib/kipps.js")>()), kipps: k }));

const { startNoReplyCall } = await import("./followUpService.js");
const { KippsError } = await import("../lib/kipps.js");
const { env } = await import("../env.js");

const lead = {
  id: "lead-1",
  phone: "+919812345678",
  firstName: "Rahul",
  stage: "CONTACTED",
  isSimulated: false,
  consentAt: new Date(),
} as Parameters<typeof startNoReplyCall>[0];

const eventTypes = () => db.event.create.mock.calls.map((c) => (c as unknown as [{ data: { type: string } }])[0].data.type);

beforeEach(() => vi.clearAllMocks());

describe("startNoReplyCall", () => {
  it("call fails: no pre-call notice, the failure is on the timeline", async () => {
    k.phoneCall.mockRejectedValueOnce(new KippsError("Error creating phone call", 400, { detail: "Error creating phone call" }));
    const r = await startNoReplyCall(lead, "test");
    expect(r).toMatchObject({ outcome: "failed", status: 400 });
    expect(r.precall).toBeUndefined();
    expect(k.sendTemplate).not.toHaveBeenCalled();
    expect(eventTypes()).toEqual(["call.failed"]);
  });

  it("call starts: then the pre-call notice goes out", async () => {
    k.phoneCall.mockResolvedValueOnce({ id: "call-1" });
    const r = await startNoReplyCall(lead, "test");
    expect(r).toMatchObject({ outcome: "started", precall: "sent" });
    expect(k.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ to: lead.phone, templateName: "precall_notice" }));
    expect(eventTypes()).toEqual(["call.started", "template.sent"]);
  });

  it("opted-out or junk leads are never called", async () => {
    expect((await startNoReplyCall({ ...lead, stage: "OPTOUT" }, "test")).outcome).toBe("not_callable");
    expect(k.phoneCall).not.toHaveBeenCalled();
  });

  it("at night the buyer is not called: no call, no notice, and the time it may go is on the timeline", async () => {
    const saved = { start: env.CALL_START_HOUR, end: env.CALL_END_HOUR };
    Object.assign(env, { CALL_START_HOUR: 9, CALL_END_HOUR: 21 });
    try {
      const night = new Date("2026-12-16T22:30:00+05:30");
      const r = await startNoReplyCall(lead, "rep_no_ack", night);
      expect(r).toMatchObject({ outcome: "deferred", until: new Date("2026-12-17T09:00:00+05:30") });
      expect(k.phoneCall).not.toHaveBeenCalled();
      expect(k.sendTemplate).not.toHaveBeenCalled();
      expect(eventTypes()).toEqual(["call.deferred"]);

      k.phoneCall.mockResolvedValueOnce({ id: "call-2" });
      expect((await startNoReplyCall(lead, "rep_no_ack", new Date("2026-12-17T09:00:00+05:30"))).outcome).toBe("started");
    } finally {
      Object.assign(env, { CALL_START_HOUR: saved.start, CALL_END_HOUR: saved.end });
    }
  });
});
