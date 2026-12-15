import { describe, expect, it } from "vitest";
import { timeLeft } from "./time-left";

const at = (min: number) => new Date(Date.UTC(2026, 11, 15, 10, 0) + min * 60_000).toISOString();
const now = (min: number) => Date.parse(at(min));

describe("timeLeft", () => {
  it("part way through the window", () => {
    expect(timeLeft(at(0), at(15), now(9))).toEqual({ pct: 60, text: "6 min left", late: false });
  });

  it("past the due time", () => {
    expect(timeLeft(at(0), at(15), now(18))).toEqual({ pct: 100, text: "3 min late", late: true });
  });

  it("rounds a part minute left up", () => {
    expect(timeLeft(at(0), at(15), now(9.5)).text).toBe("6 min left");
  });

  it("just past due says 1 min late, never 0", () => {
    expect(timeLeft(at(0), at(15), now(15.2))).toMatchObject({ text: "1 min late", late: true });
  });

  it("before the window starts is 0 %", () => {
    expect(timeLeft(at(0), at(15), now(-1)).pct).toBe(0);
  });
});
