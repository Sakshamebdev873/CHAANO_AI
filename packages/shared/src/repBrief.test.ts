import { describe, expect, it } from "vitest";
import { bhkLabel, formatInr, repBrief } from "./repBrief";

describe("formatInr", () => {
  it("reads like a rep says it", () => {
    expect(formatInr(85e5)).toBe("₹85L");
    expect(formatInr(1.2e7)).toBe("₹1.2Cr");
    expect(formatInr(8e5)).toBe("₹8L");
    expect(formatInr(54_300)).toBe("₹54k");
  });
});

describe("repBrief", () => {
  it("puts every known part in order", () => {
    expect(
      repBrief(
        {
          budget: "85 lakh",
          bhk: "3",
          location: "Wakad",
          timelineMonths: 2,
          decisionMaker: "family",
          loanStatus: "pre-approved",
          downPaymentGapInr: 8e5,
          objection: "price",
        },
        "parking kitni hai?",
      ),
    ).toBe("Budget ₹85L · 3 BHK · Wakad · buying in 2 months · decides: family · down payment short ₹8L · objection: price · Asked: parking kitni hai?");
  });

  it("shows the loan status and visit feedback when there is no gap", () => {
    expect(repBrief({ bhk: "2 bhk", loanStatus: "pre-approved", visitFeedback: "bad" })).toBe("2 BHK · loan: pre-approved · visit: pasand nahi aayi");
  });

  it("is empty for an empty lead", () => {
    expect(repBrief({})).toBe("");
  });

  it("stays one line under 600 chars", () => {
    const out = repBrief({ budget: "80L", objection: "a\nb" }, "x".repeat(2000));
    expect(out.length).toBeLessThanOrEqual(600);
    expect(out).not.toMatch(/[\n\t]/);
  });
});

it.each([["3", "3 BHK"], ["3BHK", "3 BHK"], ["2 bhk", "2 BHK"]])("bhkLabel %s → %s", (a, b) => expect(bhkLabel(a)).toBe(b));
