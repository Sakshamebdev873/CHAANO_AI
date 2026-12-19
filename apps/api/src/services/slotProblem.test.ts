import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";
let f: typeof import("./followUpService.js");
beforeAll(async () => {
  f = await import("./followUpService.js");
});

// Sat 19 Dec 2026, 4:30 pm IST
const now = new Date("2026-12-19T11:00:00Z");

describe("slotProblem", () => {
  it.each([
    ["Sat 5 Dec 2026, 11am", "past"],
    ["5 Dec 11am", "past"],
    ["31 Feb 11am", "past"],
    ["aaj 11am", "past"],
    ["2026-12-18 11:00", "past"],
    ["kal 3am", "closed"],
    ["Monday 9 baje raat", "closed"],
    ["Sunday 11am", null],
    ["aaj 6 baje", null],
    ["Sunday", null],
    ["kal shaam ko", null],
    ["2 Jan 11 baje", null],
    ["Sunday 10am", null],
  ])("%s → %s", (text, want) => expect(f.slotProblem(text, now)).toBe(want));
});

describe("parseVisitSlot: Hindi days and day/month", () => {
  it.each([
    ["Ravivar 11 baje", "2026-12-20T05:30:00.000Z"],
    ["shanivar 4 baje", "2026-12-26T10:30:00.000Z"],
    ["20/12 4pm", "2026-12-20T10:30:00.000Z"],
    ["20/12/26 4pm", "2026-12-20T10:30:00.000Z"],
    ["2/1 11am", "2027-01-02T05:30:00.000Z"],
  ])("%s", (text, want) => expect(f.parseVisitSlot(text, now)?.toISOString()).toBe(want));
  it("31 Feb is not 3 March", () => expect(f.parseVisitSlot("31 Feb 11am", now)).toBeNull());
});

describe("datedSlot", () => {
  it.each([
    ["kal 4 baje", "Sun 20 Dec, 4pm"],
    ["Sunday 5:30", "Sun 20 Dec, 5:30pm"],
    ["2026-12-20 16:00", "Sun 20 Dec, 4pm"],
    ["Sat 26 Dec, 11am", "Sat 26 Dec, 11am"],
    ["kal shaam ko", "kal shaam ko"],
  ])("%s", (text, want) => expect(f.datedSlot(text, f.parseVisitSlot(text, now))).toBe(want));
});
