// syncLeadToKipps with Prisma and the Kipps client mocked: no DB, no network, no credits.
// A repeat form submit or a re-uploaded sheet must refresh the contact, not start the paid workflow again.
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

const db = vi.hoisted(() => ({
  lead: { findUnique: vi.fn(), update: vi.fn(async () => ({})) },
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

const { syncLeadToKipps } = await import("./kippsSync.js");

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
