import { describe, expect, it } from "vitest";
import { loanCheck, loanCheckText, noIncome, parseEmiInr, parseMonthlyInr, parseSavingsInr } from "./loan";

describe("parseMonthlyInr", () => {
  it("reads income the way buyers type it", () => {
    expect(parseMonthlyInr("90")).toBe(90_000);
    expect(parseMonthlyInr("90k")).toBe(90_000);
    expect(parseMonthlyInr("1.2 lakh")).toBe(120_000);
    expect(parseMonthlyInr("₹1,50,000 per month")).toBe(150_000);
    expect(parseMonthlyInr("pata nahi")).toBeUndefined();
    expect(parseMonthlyInr(undefined)).toBeUndefined();
  });
  it("no income: a plain zero, not a refusal to say", () => {
    for (const t of ["0", "zero", "0 salary", "₹0"]) expect(noIncome(t)).toBe(true);
    for (const t of ["nahi bataunga", "pata nahi", "90k", "0.9 lakh", undefined]) expect(noIncome(t)).toBe(false);
  });
  it("no income: the text does not blame an EMI", () => {
    const text = loanCheckText(loanCheck({ priceInr: 1e7, monthlyIncome: 0, savingsInr: 20e5 }));
    expect(text).toContain("income");
    expect(text).not.toContain("EMI");
  });
  it("EMIs: 'nahi' is zero", () => {
    expect(parseEmiInr("nahi koi EMI nahi")).toBe(0);
    expect(parseEmiInr("10k car loan")).toBe(10_000);
  });
  it("savings: a bare number means lakhs", () => {
    expect(parseSavingsInr("15")).toBe(15e5);
    expect(parseSavingsInr("15 lakh")).toBe(15e5);
    expect(parseSavingsInr("kuch nahi")).toBe(0);
  });
});

describe("loanCheck", () => {
  it("₹85L flat, ₹1.5L income, ₹10k EMI, ₹15L saved: a stretch of ₹2L", () => {
    const c = loanCheck({ priceInr: 85e5, monthlyIncome: 150_000, existingEmi: 10_000, savingsInr: 15e5 });
    expect(c.loanInr).toBe(6_800_000);
    expect(Math.abs(c.emiInr - 59_000)).toBeLessThanOrEqual(1000);
    expect(c.downPaymentInr).toBe(1_700_000);
    expect(c.gapInr).toBe(200_000);
    expect(c.fits).toBe("stretch");
  });

  it("₹40k income for an ₹85L flat: does not fit", () => {
    expect(loanCheck({ priceInr: 85e5, monthlyIncome: 40_000, savingsInr: 5e5 }).fits).toBe("no");
  });

  it("enough savings: fits", () => {
    expect(loanCheck({ priceInr: 85e5, monthlyIncome: 200_000, savingsInr: 20e5 }).fits).toBe("yes");
  });

  it("says it in one line, as an estimate", () => {
    const text = loanCheckText(loanCheck({ priceInr: 85e5, monthlyIncome: 150_000, existingEmi: 10_000, savingsInr: 15e5 }));
    expect(text).toBe("Estimate: loan ~₹68L, EMI ~₹59k/mahina. Down payment ₹17L; aapki savings ke baad ₹2L aur chahiye. Ye sirf estimate hai, bank approval nahi.");
    expect(text).not.toMatch(/\n/);
  });
});

// Found live on 18 Dec: "18 LPA" was read as ₹18,000 a month and the buyer was told "loan ~₹0".
describe("income the way Indian buyers say it", () => {
  it.each([
    ["18 LPA", 150_000],
    ["18 lpa", 150_000],
    ["12 lakh per annum", 100_000],
    ["package 24 lakh", 200_000],
    ["CTC 18", 150_000],
    ["saal ka 12 lakh", 100_000],
    ["15 lakh", 125_000], // nobody in this price band earns 15 lakh a month
    ["1.5-2 lakh", 200_000],
    ["1 lakh 20 hazar", 120_000],
    ["डेढ़ लाख", 150_000],
    ["2 lakh mahine ka", 200_000],
  ])("%s", (text, want) => expect(parseMonthlyInr(text)).toBe(want));

  it("reads savings and EMIs in Devanagari and in two parts", () => {
    expect(parseSavingsInr("बीस लाख")).toBe(20e5);
    expect(parseSavingsInr("10-15 lakh")).toBe(15e5);
    expect(parseEmiInr("koi EMI nahi")).toBe(0);
    expect(parseEmiInr("nahi hai")).toBe(0);
  });

  it("does not quote a ₹0 loan when the EMIs already use up the income", () => {
    const text = loanCheckText(loanCheck({ priceInr: 1e7, monthlyIncome: 30_000, existingEmi: 20_000, savingsInr: 20e5 }));
    expect(text).not.toContain("₹0");
    expect(text).toContain("estimate");
  });
});
