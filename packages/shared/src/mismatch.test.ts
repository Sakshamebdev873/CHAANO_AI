import { describe, expect, it } from "vitest";
import { projectMismatch, scoreLead, tierFor } from "./score";

// A keen buyer: everything strong, so only the mismatch decides the tier.
const keen = {
  timeline: 1,
  financing: "own_funds" as const,
  decisionMaker: "self" as const,
  locality: "Wakad",
  replyMinutes: 5,
  answers: 5,
  source: "referral",
};

describe("project mismatch → COLD (Gemini agreement check, 16 Dec)", () => {
  it("budget far below the cheapest unit", () => {
    const r = scoreLead({ ...keen, bhk: "2", budgetInr: 45e5 });
    expect(r.tier).toBe("COLD");
    expect(r.reasons[0]).toMatch(/project mismatch: budget 45L/);
  });

  it("wants ready-to-move from an under-construction project", () => {
    const r = scoreLead({ ...keen, bhk: "3", budgetInr: 1e7, possessionPref: "ready" });
    expect(r.tier).toBe("COLD");
    expect(r.reasons[0]).toMatch(/ready-to-move/);
  });

  it("wants a BHK the project doesn't have", () => {
    const r = scoreLead({ ...keen, bhk: "4 BHK", budgetInr: 1.1e7 });
    expect(r.tier).toBe("COLD");
    expect(r.reasons[0]).toMatch(/wants 4 BHK, project has 2\/3 BHK/);
  });

  it("a booked visit stays HOT, with the mismatch flagged for the rep", () => {
    const r = scoreLead({ ...keen, bhk: "4", budgetInr: 1.1e7, visitSlot: "Sat 11am" });
    expect(r.tier).toBe("HOT");
    expect(r.reasons).toContain("check: wants 4 BHK, project has 2/3 BHK");
  });

  it("junk and no-reply still win over a mismatch", () => {
    expect(tierFor({ score: 50, budgetFit: "far", disqualifier: "broker", mismatch: ["x"] }).tier).toBe("JUNK");
    expect(tierFor({ score: 0, budgetFit: "far", replied: false, mismatch: ["x"] }).tier).toBe("UNKNOWN");
  });

  it("no mismatch: near budget (within 15%), above the band, flexible possession, unknown BHK", () => {
    expect(projectMismatch({ budgetInr: 62e5 })).toEqual([]);
    expect(projectMismatch({ budgetInr: 1.5e7 })).toEqual([]);
    expect(projectMismatch({ possessionPref: "any", bhk: "3" })).toEqual([]);
    expect(projectMismatch({})).toEqual([]);
  });

  it("a keen, matching buyer is still HOT", () => {
    expect(scoreLead({ ...keen, bhk: "3", budgetInr: 1e7, possessionPref: "under_construction", visitSoon: true }).tier).toBe("HOT");
  });
});
