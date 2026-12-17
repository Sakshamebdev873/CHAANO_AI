// Consent log against a real Postgres. Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { recordConsent } from "./consentService.js";
import { upsertLeadGroup } from "./leadService.js";

const run = process.env.DB_TESTS === "1";

describe.skipIf(!run)("consent log (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.consentRecord.deleteMany();
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("writes one row and one timeline event", async () => {
    const lead = await prisma.lead.create({ data: { phone: "+919800000201" } });
    const at = "2026-12-17T10:00:00.000Z";
    await recordConsent(lead.id, "call_request", "buyer_tap", { at });
    const rows = await prisma.consentRecord.findMany({ where: { leadId: lead.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "call_request", source: "buyer_tap" });
    const events = await prisma.event.findMany({ where: { leadId: lead.id, type: "consent.call_request" } });
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ source: "buyer_tap", at });
  });

  it("a consenting form lead gets a whatsapp_optin record once; a repeat enquiry restarts lastInboundAt", async () => {
    const input = { phone: "9800000202", source: "form", consent: true, consentSource: "form:checkbox" } as never;
    const { lead } = await upsertLeadGroup({ e164: "+919800000202", inputs: [input], raws: [{}] });
    expect(await prisma.consentRecord.count({ where: { leadId: lead.id, kind: "whatsapp_optin" } })).toBe(1);
    expect(lead.lastInboundAt).toBeNull();
    await upsertLeadGroup({ e164: "+919800000202", inputs: [input], raws: [{}] });
    expect(await prisma.consentRecord.count({ where: { leadId: lead.id } })).toBe(1);
    const again = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(again.lastInboundAt).not.toBeNull();
  });
});
