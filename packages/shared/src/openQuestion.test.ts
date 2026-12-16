import { describe, expect, it } from "vitest";
import { qualificationPayloadSchema, questionKey, signalsFromQualification } from "./index";

describe("open_question in save_qualification", () => {
  it("keeps the buyer's question, trimmed and capped at 300 characters", () => {
    const q = qualificationPayloadSchema.parse({ phone: "9812345678", open_question: "  Photos aur floor plan bhejo  " });
    expect(q.open_question).toBe("Photos aur floor plan bhejo");
    const long = qualificationPayloadSchema.parse({ phone: "9812345678", open_question: "x".repeat(900) });
    expect(long.open_question).toHaveLength(300);
  });

  it.each(["null", "N/A", "-", "", "none", null])("treats %s as no question", (v) => {
    expect(qualificationPayloadSchema.parse({ phone: "9812345678", open_question: v }).open_question).toBeUndefined();
  });

  it("is not counted as an answer and does not change the signals", () => {
    const base = { phone: "9812345678", bhk: "3 BHK", budget: "90 lakh", timeline: "2 mahine" };
    const a = signalsFromQualification(qualificationPayloadSchema.parse(base));
    const b = signalsFromQualification(qualificationPayloadSchema.parse({ ...base, open_question: "kaunsa floor khali hai?" }));
    expect(b).toEqual(a);
  });
});

describe("questionKey", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(questionKey("Photos bhejo?")).toBe(questionKey("photos   bhejo"));
    expect(questionKey("EMI kitni banegi??")).toBe("emi kitni banegi");
  });

  it("keeps Hindi vowel signs, so different Hindi questions stay different", () => {
    expect(questionKey("फोटो भेजो?")).toBe("फोटो भेजो");
    expect(questionKey("फोटो भेजो")).not.toBe(questionKey("फ्लोर प्लान भेजो"));
  });
});
