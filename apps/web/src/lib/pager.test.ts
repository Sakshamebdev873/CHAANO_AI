import { describe, expect, it } from "vitest";
import { pagerCanPrev, pagerCursor, pagerNext, pagerPrev, pagerRange, pagerStart } from "./pager";

describe("pager", () => {
  it("starts on page 1 with no Previous", () => {
    const s = pagerStart();
    expect(pagerCanPrev(s)).toBe(false);
    expect(pagerCursor(s)).toBeNull();
  });

  it("Next moves to the cursor; Previous comes back", () => {
    const s = pagerNext(pagerStart(), "c1");
    expect(pagerCanPrev(s)).toBe(true);
    expect(pagerCursor(s)).toBe("c1");
    const back = pagerPrev(s);
    expect(pagerCursor(back)).toBeNull();
    expect(pagerCanPrev(back)).toBe(false);
  });

  it("Previous on the first page stays on the first page", () => {
    expect(pagerPrev(pagerStart())).toEqual(pagerStart());
  });

  it("a filter change (a fresh start) has no Previous", () => {
    const deep = pagerNext(pagerNext(pagerStart(), "c1"), "c2");
    expect(pagerCanPrev(deep)).toBe(true);
    expect(pagerCanPrev(pagerStart())).toBe(false);
  });

  it("describes the range shown", () => {
    const s = pagerStart();
    expect(pagerRange(s, 10, 10, 612)).toBe("1–10 of 612");
    expect(pagerRange(pagerNext(s, "c1"), 10, 10, 612)).toBe("11–20 of 612");
    expect(pagerRange(s, 10, 0, 0)).toBe("0 of 0");
  });

  it("uses Indian digit grouping", () => {
    expect(pagerRange(pagerStart(), 50, 50, 123456)).toBe("1–50 of 1,23,456");
  });

  it("a short last page ends at the total", () => {
    expect(pagerRange(pagerNext(pagerStart(), "c1"), 10, 3, 13)).toBe("11–13 of 13");
  });
});
