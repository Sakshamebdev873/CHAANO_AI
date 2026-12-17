// Loan Mitra in the chat against a real Postgres.
// Run with: DB_TESTS=1 pnpm test (on PGlite, never on the Neon dev DB: it wipes the lead tables).
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { drain } from "./lib/background.js";
import { prisma } from "./lib/prisma.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const PHONE = "+919812343001";

async function save(body: Record<string, unknown>) {
  const res = await request(app).post("/hooks/kipps/qualification").set({ "X-Chhaano-Secret": "test-secret" }).send({ phone: PHONE, ...body });
  await drain();
  return res;
}

describe.skipIf(!run)("Loan Mitra (db)", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await prisma.consentRecord.deleteMany();
    await prisma.followUp.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.qualification.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.rep.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("income + EMI + savings → the loan line in the reply, the result on the lead", async () => {
    const res = await save({ name: "Rohit", budget: "85 lakh", monthly_income: "1.5 lakh", existing_emi: "10k", savings: "15 lakh" });
    expect(res.body.loan_check).toContain("Estimate: loan ~₹68L");
    expect(res.body.next).toContain("loan_check text word for word");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } });
    expect(lead).toMatchObject({ monthlyIncome: 150_000, existingEmi: 10_000, savingsInr: 15e5, affordability: "stretch", downPaymentGapInr: 200_000 });

    // A later save without loan answers keeps them and does not repeat the line.
    const later = await save({ bhk: "2 BHK" });
    expect(later.body.loan_check).toBeUndefined();
    expect(await prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } })).toMatchObject({ monthlyIncome: 150_000, affordability: "stretch" });
  });

  it("asked the price: the Sach Sheet line with RERA; unknown BHK: none", async () => {
    const none = await save({ wants_cost_sheet: true });
    expect(none.body.cost_sheet).toBeUndefined();
    const res = await save({ bhk: "2 BHK", wants_cost_sheet: "yes" });
    expect(res.body.cost_sheet).toContain("All-in ~₹77L–₹91L");
    expect(res.body.cost_sheet).toContain("RERA ");
    expect(res.body.next).toContain("cost sheet word for word");
  });

  it("no budget: Loan Mitra checks against the lowest price of their BHK", async () => {
    await save({ bhk: "3 BHK", monthly_income: "2 lakh", savings: "10 lakh" });
    // ₹98L: loan 80% = ₹78.4L, down payment ₹19.6L, ₹10L saved → ₹9.6L short (under 10%: stretch).
    expect(await prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } })).toMatchObject({ affordability: "stretch", downPaymentGapInr: 960_000 });
  });

  it("'pata nahi' or a bare '90': no nonsense", async () => {
    const res = await save({ budget: "85 lakh", monthly_income: "pata nahi" });
    expect(res.body.loan_check).toBeUndefined();
    const ninety = await save({ monthly_income: "90" });
    expect(ninety.body.loan_check).toContain("Estimate");
    expect((await prisma.lead.findUniqueOrThrow({ where: { phone: PHONE } })).monthlyIncome).toBe(90_000);
  });
});
