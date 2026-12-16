import { describe, expect, it } from "vitest";
import { callWindowOpensAt, istDayStart } from "./ist.js";

describe("istDayStart", () => {
  it("23:50 IST on 15 Dec belongs to 15 Dec", () => {
    expect(istDayStart(new Date("2026-12-15T18:20:00Z")).toISOString()).toBe("2026-12-14T18:30:00.000Z");
  });
  it("00:10 IST on 16 Dec belongs to 16 Dec", () => {
    expect(istDayStart(new Date("2026-12-15T18:40:00Z")).toISOString()).toBe("2026-12-15T18:30:00.000Z");
  });
  it("midnight IST exactly starts that day", () => {
    expect(istDayStart(new Date("2026-12-15T18:30:00Z")).toISOString()).toBe("2026-12-15T18:30:00.000Z");
  });
});

describe("callWindowOpensAt (9 am–9 pm IST)", () => {
  const ist = (s: string) => new Date(`${s}+05:30`);
  it("open during the day", () => {
    expect(callWindowOpensAt(ist("2026-12-16T09:00:00"), 9, 21)).toBeNull();
    expect(callWindowOpensAt(ist("2026-12-16T20:59:00"), 9, 21)).toBeNull();
  });
  it("after 9 pm: tomorrow 9 am", () => {
    expect(callWindowOpensAt(ist("2026-12-16T21:00:00"), 9, 21)).toEqual(ist("2026-12-17T09:00:00"));
    expect(callWindowOpensAt(ist("2026-12-16T23:59:00"), 9, 21)).toEqual(ist("2026-12-17T09:00:00"));
  });
  it("before 9 am: today 9 am", () => {
    expect(callWindowOpensAt(ist("2026-12-17T00:30:00"), 9, 21)).toEqual(ist("2026-12-17T09:00:00"));
    expect(callWindowOpensAt(ist("2026-12-17T08:59:00"), 9, 21)).toEqual(ist("2026-12-17T09:00:00"));
  });
});
