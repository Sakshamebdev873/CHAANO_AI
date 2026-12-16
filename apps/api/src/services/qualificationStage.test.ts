import { describe, expect, it } from "vitest";
import { settleStage } from "./qualificationService.js";

describe("settleStage: a save never moves a lead backwards", () => {
  it("keeps a HOT lead whose rep has the card when a partial save scores WARM", () => {
    expect(settleStage("HOT_HANDED_OFF", "WARM")).toEqual({ stage: "HOT_HANDED_OFF", kept: true });
    expect(settleStage("HOT_HANDED_OFF", "COLD")).toEqual({ stage: "HOT_HANDED_OFF", kept: true });
    expect(settleStage("HOT_HANDED_OFF", "CONTACTED")).toEqual({ stage: "HOT_HANDED_OFF", kept: true });
  });

  it("keeps a booked visit", () => {
    expect(settleStage("VISIT_BOOKED", "HOT_HANDED_OFF")).toEqual({ stage: "VISIT_BOOKED", kept: true });
    expect(settleStage("VISIT_BOOKED", "WARM")).toEqual({ stage: "VISIT_BOOKED", kept: true });
  });

  it("keeps WARM over COLD", () => {
    expect(settleStage("WARM", "COLD")).toEqual({ stage: "WARM", kept: true });
  });

  it("still moves forwards", () => {
    expect(settleStage("QUALIFYING", "WARM")).toEqual({ stage: "WARM", kept: false });
    expect(settleStage("WARM", "HOT_HANDED_OFF")).toEqual({ stage: "HOT_HANDED_OFF", kept: false });
    expect(settleStage("HOT_HANDED_OFF", "VISIT_BOOKED")).toEqual({ stage: "VISIT_BOOKED", kept: false });
    expect(settleStage("COLD", "COLD")).toEqual({ stage: "COLD", kept: false });
  });

  it("JUNK and OPTOUT still win, and OPTOUT is final", () => {
    expect(settleStage("HOT_HANDED_OFF", "JUNK")).toEqual({ stage: "JUNK", kept: false });
    expect(settleStage("VISIT_BOOKED", "OPTOUT")).toEqual({ stage: "OPTOUT", kept: false });
    expect(settleStage("OPTOUT", "HOT_HANDED_OFF")).toEqual({ stage: "OPTOUT", kept: false });
  });

  it("a JUNK lead that answers properly can come back", () => {
    expect(settleStage("JUNK", "WARM")).toEqual({ stage: "WARM", kept: false });
  });
});
