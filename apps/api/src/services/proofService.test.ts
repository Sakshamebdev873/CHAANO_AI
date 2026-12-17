// CP Shield proof pack. maskPhone / canonicalJson are pure; the pack itself needs a real Postgres.
// Run the DB part with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { prisma } from "../lib/prisma.js";
import { buildProofPack, canonicalJson, maskPhone } from "./proofService.js";

describe("proof helpers", () => {
  it("masks all but the last 4 digits", () => {
    expect(maskPhone("+919812345678")).toBe("+91 ••••• •5678");
  });
  it("hashes the same content the same, whatever the key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [2, { x: 2, y: 1 }] }, b: 1 }));
  });
});

const run = process.env.DB_TESTS === "1";

describe.skipIf(!run)("buildProofPack (db)", { timeout: 30_000 }, () => {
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

  it("fills the pack, masks the phone, and the hash changes when the record does", async () => {
    const lead = await prisma.lead.create({
      data: {
        phone: "+919812346001",
        firstName: "Kavya",
        project: "Demo Heights",
        firstContactAt: new Date("2026-12-17T10:00:40Z"),
        visitSlotText: "Sat 20 Dec, 11am",
        visitAttendedAt: new Date("2026-12-20T05:35:00Z"),
        visitFeedback: "good",
        enquiries: { create: { source: "99acres", raw: {}, createdAt: new Date("2026-12-17T10:00:00Z") } },
        consents: { create: { kind: "whatsapp_optin", source: "99acres:opt-in", at: new Date("2026-12-17T10:00:00Z") } },
      },
    });
    await prisma.event.create({ data: { leadId: lead.id, type: "template.sent", payload: { kind: "visit_confirmation" } } });
    await prisma.event.create({ data: { leadId: lead.id, type: "followup.planned", payload: {} } }); // not proof

    const now = new Date("2026-12-21T10:00:00Z");
    const pack = (await buildProofPack(lead.id, now))!;
    expect(pack.lead).toEqual({ name: "Kavya", phoneMasked: "+91 ••••• •6001", project: "Demo Heights" });
    expect(JSON.stringify(pack)).not.toContain("9812346001");
    expect(pack.firstEnquiryAt).toBe("2026-12-17T10:00:00.000Z");
    expect(pack.consents).toEqual([{ kind: "whatsapp_optin", source: "99acres:opt-in", at: "2026-12-17T10:00:00.000Z" }]);
    expect(pack.visit).toMatchObject({ slot: "Sat 20 Dec, 11am", attendedAt: "2026-12-20T05:35:00.000Z", feedback: "good" });
    expect(pack.visit.confirmationSentAt).not.toBeNull();
    expect(pack.timeline.map((t) => t.type)).toEqual(["template.sent"]);
    expect(pack.sha256).toMatch(/^[0-9a-f]{64}$/);

    // Issued again later: same records, same hash.
    expect((await buildProofPack(lead.id, new Date("2026-12-22T10:00:00Z")))!.sha256).toBe(pack.sha256);
    await prisma.event.create({ data: { leadId: lead.id, type: "escalation.acked", payload: {} } });
    expect((await buildProofPack(lead.id, now))!.sha256).not.toBe(pack.sha256);
  });

  it("unknown id: null, and the route says 404", async () => {
    expect(await buildProofPack("nope")).toBeNull();
    const res = await request(createApp()).get("/api/leads/nope/proof").set({ "X-Server-Secret": "test-server-secret" });
    expect(res.status).toBe(404);
  });
});
