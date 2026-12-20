// syncLeadToKipps with Prisma and the Kipps client mocked: no DB, no network, no credits.
// A repeat form submit or a re-uploaded sheet must refresh the contact, not start the paid workflow again.
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

const db = vi.hoisted(() => ({
  lead: { findUnique: vi.fn(), update: vi.fn(async () => ({})), findMany: vi.fn(async () => [] as unknown[]) },
  event: { create: vi.fn(async () => ({})), findFirst: vi.fn() },
}));
const k = vi.hoisted(() => ({
  isConfigured: () => true,
  isTriageConfigured: () => true,
  upsertContact: vi.fn(async () => ({ created: false })),
  triggerWorkflow: vi.fn(async () => ({ ok: true })),
}));

vi.mock("../lib/prisma.js", () => ({ prisma: db }));
vi.mock("../lib/kipps.js", async (orig) => ({ ...(await orig<typeof import("../lib/kipps.js")>()), kipps: k }));
vi.mock("./followUpService.js", () => ({ sendLeadOpener: vi.fn(async () => "skipped:not_new") }));

const { retryFailedSyncs, syncLeadToKipps } = await import("./kippsSync.js");

const lead = {
  id: "lead-1",
  phone: "+919812345678",
  firstName: "Rahul",
  stage: "NEW",
  isSimulated: false,
  consentAt: new Date(),
  kippsSyncedAt: null,
  sources: ["form"],
  enquiryCount: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.lead.findUnique.mockResolvedValue(lead);
});

describe("syncLeadToKipps: workflow runs once per lead", () => {
  it("a new lead starts the workflow", async () => {
    db.event.findFirst.mockResolvedValue(null);
    await expect(syncLeadToKipps("lead-1")).resolves.toBe("synced");
    expect(k.triggerWorkflow).toHaveBeenCalledTimes(1);
  });

  it("a lead the workflow already took only gets its contact refreshed", async () => {
    db.event.findFirst.mockResolvedValue({ id: "ev-1" }); // an earlier kipps.workflow event
    db.lead.findUnique.mockResolvedValue({ ...lead, stage: "HOT_HANDED_OFF", enquiryCount: 2, kippsSyncedAt: new Date() });
    await expect(syncLeadToKipps("lead-1")).resolves.toBe("synced");
    expect(k.upsertContact).toHaveBeenCalledTimes(1);
    expect(k.triggerWorkflow).not.toHaveBeenCalled();
  });

  it("looks for the earlier run by lead and event type", async () => {
    db.event.findFirst.mockResolvedValue(null);
    await syncLeadToKipps("lead-1");
    expect(db.event.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { leadId: "lead-1", type: "kipps.workflow" } }));
  });
});

describe("a buyer who said STOP, or turned out junk, after Kipps had them as HOT", () => {
  const was = { ...lead, tier: "JUNK", whyHot: "Score 85 · visit booked", junkReason: null, visitSlotText: "Sat 26 Dec, 11am", kippsSyncedAt: new Date() };
  it.each(["OPTOUT", "JUNK"])("%s: the contact loses its hot-lead and visit-booked tags", async (stage) => {
    db.lead.findUnique.mockResolvedValue({ ...was, stage });
    await expect(syncLeadToKipps("lead-1", { contactOnly: true })).resolves.toBe("synced");
    const [body, drop] = k.upsertContact.mock.calls[0] as unknown as [{ tags: string[]; custom_fields: Record<string, unknown> }, string[]];
    expect(body.tags).toEqual(["chhaano"]);
    expect(drop).toEqual(expect.arrayContaining(["hot-lead", "visit-booked"]));
    expect(body.custom_fields).toMatchObject({ stage: stage.toLowerCase(), tier: "Junk" });
    expect(String(body.custom_fields.why_hot)).not.toContain("Score 85");
    expect(k.triggerWorkflow).not.toHaveBeenCalled();
  });
  it("one Kipps never had stays out", async () => {
    db.lead.findUnique.mockResolvedValue({ ...was, stage: "OPTOUT", kippsSyncedAt: null });
    await expect(syncLeadToKipps("lead-1", { contactOnly: true })).resolves.toBe("skipped:junk");
    expect(k.upsertContact).not.toHaveBeenCalled();
  });
  it("only a field refresh gets through, never a full sync", async () => {
    db.lead.findUnique.mockResolvedValue({ ...was, stage: "OPTOUT" });
    await expect(syncLeadToKipps("lead-1")).resolves.toBe("skipped:junk");
  });
});

describe("retryFailedSyncs: a new lead whose first push to Kipps failed", () => {
  const NOW = new Date("2026-12-16T10:00:00Z");
  const ago = (min: number) => ({ createdAt: new Date(NOW.getTime() - min * 60_000) });

  it("is retried once the backoff has passed, and the retry is on the timeline", async () => {
    db.lead.findMany.mockResolvedValueOnce([{ id: "lead-1", events: [ago(6)] }]);
    expect(await retryFailedSyncs(NOW)).toBe(1);
    expect(k.upsertContact).toHaveBeenCalledTimes(1);
    expect(db.event.create).toHaveBeenCalledWith({ data: { leadId: "lead-1", type: "kipps.retry", payload: { attempt: 1, outcome: "synced" } } });
  });

  it("waits longer after each failure: 5, 10, 20 minutes", async () => {
    db.lead.findMany.mockResolvedValueOnce([
      { id: "too-soon", events: [ago(3)] },
      // two attempts (contact + workflow failures of one attempt count once): needs 10 min
      { id: "second-too-soon", events: [ago(8), { createdAt: new Date(NOW.getTime() - 8 * 60_000 - 1000) }, ago(20)] },
    ]);
    expect(await retryFailedSyncs(NOW)).toBe(0);
    expect(k.upsertContact).not.toHaveBeenCalled();
  });

  it("gives up after 3 retries", async () => {
    db.lead.findMany.mockResolvedValueOnce([{ id: "lead-1", events: [ago(100), ago(200), ago(300), ago(400)] }]);
    expect(await retryFailedSyncs(NOW)).toBe(0);
  });
});
