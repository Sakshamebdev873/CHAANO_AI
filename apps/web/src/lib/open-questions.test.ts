import { describe, expect, it } from "vitest";
import { EVENT_TEXT, eventDetail, openQuestions, type LeadDetail } from "./lead-detail";

const ev = (id: string, type: string, payload: Record<string, unknown>, createdAt: string): LeadDetail["events"][number] => ({ id, type, payload, createdAt });

describe("open questions on the lead page", () => {
  it("lists only open-question events, newest first, skipping empty ones", () => {
    const events = [
      ev("1", "qual.saved", { tier: "WARM", score: 50 }, "2026-12-16T10:00:00Z"),
      ev("2", "qual.open_question", { question: "Photos bhejo" }, "2026-12-16T10:01:00Z"),
      ev("3", "qual.open_question", { question: "  " }, "2026-12-16T10:02:00Z"),
      ev("4", "qual.open_question", { question: "Kaunsa floor khali hai?" }, "2026-12-16T10:03:00Z"),
    ];
    expect(openQuestions(events).map((q) => q.question)).toEqual(["Kaunsa floor khali hai?", "Photos bhejo"]);
    expect(openQuestions([])).toEqual([]);
  });

  it("reads on the timeline with the question as the detail", () => {
    const e = ev("2", "qual.open_question", { question: "EMI kitni banegi?" }, "2026-12-16T10:01:00Z");
    expect(EVENT_TEXT["qual.open_question"]).toContain("noted for the expert");
    expect(eventDetail(e)).toBe("EMI kitni banegi?");
  });
});
