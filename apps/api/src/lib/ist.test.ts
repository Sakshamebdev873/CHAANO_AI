import { describe, expect, it } from "vitest";
import { istDayStart } from "./ist.js";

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
