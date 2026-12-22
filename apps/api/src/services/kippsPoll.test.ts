// The backup poll with Prisma, the Kipps client and saveQualification mocked: no DB, no network.
// The poll exists for saves the webhook missed. A lead the webhook already saved must not be re-scored from
// Lead Qualification's params, and one bad lead must not stop the rest.
import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused",
  KIPPS_TRIAGE_CAMPAIGN_ID: "campaign-1",
});

const db = vi.hoisted(() => ({
  qualification: { findFirst: vi.fn(), findMany: vi.fn() },
  lead: { findUnique: vi.fn() },
}));
const k = vi.hoisted(() => ({ isConfigured: () => true, listCampaignLeads: vi.fn() }));
const save = vi.hoisted(() => ({ saveQualification: vi.fn() }));

vi.mock("../lib/prisma.js", () => ({ prisma: db }));
vi.mock("../lib/kipps.js", async (orig) => ({ ...(await orig<typeof import("../lib/kipps.js")>()), kipps: k }));
vi.mock("./qualificationService.js", () => save);

const { pollKippsQualifications } = await import("./kippsPoll.js");

const kippsLead = (phone: string, lastExecutedAt: string | null) => ({
  uuid: `kl-${phone}`,
  phone_number: phone,
  lead_status: "Warm",
  lead_status_params: { budget: "80 lakh" },
  last_executed_at: lastExecutedAt,
});
const webhookRow = (at: string) => ({ createdAt: new Date(at), fields: { phone: "+919812345678", budget: "80 lakh" } });
const pollRow = (at: string) => ({ createdAt: new Date(at), fields: { via: "kipps_poll", pollHash: "old" } });

beforeEach(() => {
  vi.clearAllMocks();
  db.qualification.findFirst.mockResolvedValue(null); // no earlier poll row with this hash
  db.lead.findUnique.mockResolvedValue({ createdAt: new Date("2026-12-14T00:00:00Z") });
  save.saveQualification.mockResolvedValue({ result: {}, persisted: Promise.resolve() });
});

describe("pollKippsQualifications", () => {
  it("skips a lead the webhook saved after Kipps' last workflow step", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", "2026-12-15T05:00:00")], hasMore: false });
    db.qualification.findMany.mockResolvedValue([webhookRow("2026-12-15T05:00:30Z")]);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 0 });
    expect(save.saveQualification).not.toHaveBeenCalled();
  });

  it("skips a webhook-saved lead when Kipps gives no step time", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", null)], hasMore: false });
    db.qualification.findMany.mockResolvedValue([webhookRow("2026-12-15T05:00:30Z")]);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 0 });
  });

  it("saves when Kipps moved on after the last webhook save (the webhook missed one)", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", "2026-12-15T06:00:00")], hasMore: false });
    db.qualification.findMany.mockResolvedValue([webhookRow("2026-12-15T05:00:30Z")]);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 1 });
  });

  it("earlier poll rows don't count as webhook saves", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", "2026-12-15T05:00:00")], hasMore: false });
    db.qualification.findMany.mockResolvedValue([pollRow("2026-12-15T05:30:00Z")]);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 1 });
  });

  it("one lead that fails to save does not stop the others", async () => {
    k.listCampaignLeads.mockResolvedValue({
      leads: [kippsLead("+919812345678", "2026-12-15T05:00:00"), kippsLead("+919812345679", "2026-12-15T05:00:00")],
      hasMore: false,
    });
    db.qualification.findMany.mockResolvedValue([]);
    save.saveQualification
      .mockResolvedValueOnce({ result: {}, persisted: Promise.reject(new Error("db down")) })
      .mockResolvedValueOnce({ result: {}, persisted: Promise.resolve() });
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 2, saved: 1 });
  });

  it("skips a result from before the lead was created (an old chat with the same number)", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", "2026-12-15T05:00:00")], hasMore: false });
    db.qualification.findMany.mockResolvedValue([]);
    db.lead.findUnique.mockResolvedValue({ createdAt: new Date("2026-12-22T10:40:00Z") });
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 0 });
    expect(save.saveQualification).not.toHaveBeenCalled();
  });

  it("never brings back a lead that is gone", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", "2026-12-15T05:00:00")], hasMore: false });
    db.qualification.findMany.mockResolvedValue([]);
    db.lead.findUnique.mockResolvedValue(null);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 0 });
    expect(save.saveQualification).not.toHaveBeenCalled();
  });

  it("skips a result with no step time: it can't be told apart from an old one", async () => {
    k.listCampaignLeads.mockResolvedValue({ leads: [kippsLead("+919812345678", null)], hasMore: false });
    db.qualification.findMany.mockResolvedValue([]);
    await expect(pollKippsQualifications()).resolves.toEqual({ seen: 1, saved: 0 });
  });
});
