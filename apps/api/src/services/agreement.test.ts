import { describe, expect, it } from "vitest";
import { JUDGE_SYSTEM, PERSONAS, chatWriterPrompt, parseChat, parseVerdict, rubricFor, summarizeAgreement, type AgreementRow } from "./agreement.js";

// What our rubric says for each persona. If a weight changes, this table shows which personas moved.
const EXPECTED: Record<string, string> = {
  hot_slot: "HOT",
  hot_score: "HOT",
  family_slot: "HOT",
  family_pending: "WARM",
  warm_6m: "WARM",
  strong_but_5m: "WARM",
  budget_far: "COLD", // project mismatch (16 Dec)
  budget_above: "WARM",
  browsing: "COLD",
  cold_far: "COLD",
  broker: "JUNK",
  rent: "JUNK",
  other_city: "JUNK",
  optout: "JUNK",
  nri_walkthrough: "HOT",
  for_parents: "WARM",
  ready_to_move: "COLD", // project mismatch (16 Dec)
  wants_4bhk: "COLD", // project mismatch (16 Dec)
  investor_slot: "HOT",
  slow_reply: "WARM",
};

describe("agreement personas", () => {
  it("has 20 personas with unique ids", () => {
    expect(PERSONAS).toHaveLength(20);
    expect(new Set(PERSONAS.map((p) => p.id)).size).toBe(20);
  });

  it("maps each persona to the expected rubric tier", () => {
    const got = Object.fromEntries(PERSONAS.map((p) => [p.id, rubricFor(p).tier]));
    expect(got).toEqual(EXPECTED);
  });

  it("covers every tier the judge can pick", () => {
    const tiers = new Set(PERSONAS.map((p) => rubricFor(p).tier));
    for (const t of ["HOT", "WARM", "COLD", "JUNK"]) expect(tiers).toContain(t);
  });

  it("never leaks a tier or score to the chat writer", () => {
    for (const p of PERSONAS) expect(chatWriterPrompt(p).user).not.toMatch(/\b(hot|warm|cold|junk|score|tier)\b/i);
  });

  it("gives the judge no rubric points or thresholds", () => {
    expect(JUDGE_SYSTEM).not.toMatch(/\b76\b|\bpoints?\b|score/i);
  });
});

describe("agreement parsers", () => {
  it("reads the chat writer's JSON", () => {
    expect(parseChat('{"messages":[{"from":"Riya","text":"Namaste"},{"from":"buyer","text":" 3 BHK "}]}')).toEqual([
      { from: "Riya", text: "Namaste" },
      { from: "Buyer", text: "3 BHK" },
    ]);
    expect(() => parseChat('{"messages":[]}')).toThrow();
  });

  it("reads the judge's verdict and rejects unknown tiers", () => {
    expect(parseVerdict('{"tier":"warm","reason":"6 months"}')).toEqual({ tier: "WARM", reason: "6 months" });
    expect(() => parseVerdict('{"tier":"MAYBE"}')).toThrow();
  });

  it("summarizes matches over judged rows only", () => {
    const row = (match: boolean, judged = true): AgreementRow => ({
      id: "x", label: "x", rubricTier: "HOT", rubricScore: 80, rubricReasons: [], geminiTier: judged ? (match ? "HOT" : "WARM") : null, geminiReason: "", match, chat: [],
    });
    const s = summarizeAgreement([row(true), row(true), row(false), row(false, false)]);
    expect(s).toMatchObject({ total: 4, judged: 3, matches: 2, percent: 67 });
    expect(s.disagreements).toHaveLength(1);
    expect(s.failed).toHaveLength(1);
  });
});
