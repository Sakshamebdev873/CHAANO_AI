import { describe, expect, it } from "vitest";
import { generateSimulation, summarize } from "./simulation.js";

describe("generateSimulation", () => {
  it("is reproducible for a seed", () => {
    expect(summarize(generateSimulation({ seed: 7 }))).toEqual(summarize(generateSimulation({ seed: 7 })));
  });

  it("500 enquiries end in roughly 10–25 hot buyers, with dedupe and junk on the way", () => {
    const leads = generateSimulation();
    const s = summarize(leads);
    expect(s.enquiries).toBe(500);
    expect(s.unique).toBeLessThan(470); // repeats merged
    expect(s.tiers.HOT).toBeGreaterThanOrEqual(10);
    expect(s.tiers.HOT).toBeLessThanOrEqual(25);
    expect(s.tiers.JUNK).toBeGreaterThan(50);
    expect(s.tiers.COLD).toBeGreaterThan(s.tiers.HOT);
    // Every hot lead carries a reason for the rep.
    for (const l of leads.filter((x) => x.result?.tier === "HOT" && !x.junkReason)) expect(l.whyHot).toMatch(/^Score \d+/);
  });
});
