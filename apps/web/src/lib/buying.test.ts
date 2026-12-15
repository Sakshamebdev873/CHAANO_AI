import { describe, expect, it } from "vitest";
import { buyingText } from "./buying";

describe("buyingText", () => {
  it("says this month for 0 or 1 month", () => {
    expect(buyingText(0)).toBe("This month");
    expect(buyingText(1)).toBe("This month");
  });
  it("says in N months after that", () => {
    expect(buyingText(2)).toBe("In 2 months");
    expect(buyingText(12)).toBe("In 12 months");
  });
  it("leaves the row out when unknown", () => {
    expect(buyingText(null)).toBeNull();
  });
});
