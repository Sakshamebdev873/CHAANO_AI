import { describe, expect, it } from "vitest";
import { loanCheck, loanCheckText, parseEmiInr, parseMonthlyInr, parseSavingsInr } from "./loan";

describe("parseMonthlyInr", () => {
  it("reads income the way buyers type it", () => {
    expect(parseMonthlyInr("90")).toBe(90_000);
    expect(parseMonthlyInr("90k")).toBe(90_000);
    expect(parseMonthlyInr("1.2 lakh")).toBe(120_000);
    expect(parseMonthlyInr("₹1,50,000 per month")).toBe(150_000);
    expect(parseMonthlyInr("pata nahi")).toBeUndefined();
    expect(parseMonthlyInr(undefined)).toBeUndefined();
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
