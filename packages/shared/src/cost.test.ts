import { describe, expect, it } from "vitest";
import { costSheet, costSheetText, trustLine, unitFor } from "./cost";

describe("costSheet", () => {
  it("2 BHK: stamp duty 6%, registration ₹30,000, 24 months of maintenance", () => {
    const s = costSheet("2")!;
    expect(s.stampDutyInr).toEqual([432_000, 510_000]);
    expect(s.registrationInr).toBe(30_000);
    expect(s.maintenanceDepositInr).toEqual([63_000, 68_880]);
    expect(s.allInInr).toEqual([72e5 + 432_000 + 30_000 + 63_000, 85e5 + 510_000 + 30_000 + 68_880]);
  });

  it("reads '3 BHK' too; unknown BHK → null", () => {
    expect(unitFor("3 BHK")?.priceMaxInr).toBe(1.18e7);
    expect(costSheet("4")).toBeNull();
    expect(costSheet(undefined)).toBeNull();
  });

  it("one line with the RERA number", () => {
    const text = costSheetText(costSheet("2 bhk")!, "P52100000000", "Dec 2028");
    expect(text).toBe(
      "2 BHK, carpet 750–820 sq ft · Price ₹72L–₹85L (GST + parking included) · Stamp duty ~₹4.3L–₹5.1L · Registration ₹30,000 · Maintenance deposit ~₹63k–₹69k · All-in ~₹77L–₹91L · RERA P52100000000 · Possession Dec 2028",
    );
    expect(text).not.toMatch(/\n/);
    expect(costSheetText(costSheet("3")!, "P1", "Dec 2028")).toContain("Price ₹98L–₹1.18Cr");
  });

  it("trust line", () => {
    expect(trustLine("P52100000000", "Dec 2028")).toBe("RERA P52100000000 · Possession Dec 2028");
  });
});

it("reads a BHK the voice agent saved in Devanagari", () => {
  expect(unitFor("तीन BHK")?.bhk).toBe("3");
  expect(costSheet("दो BHK")?.bhk).toBe("2 BHK");
});
