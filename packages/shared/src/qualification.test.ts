import { describe, expect, it } from "vitest";
import { qualificationPayloadSchema } from "./qualification";

describe("what the live test on 18 Dec showed", () => {
  const parse = (o: object) => qualificationPayloadSchema.parse({ phone: "9812345678", ...o });
  it("saves a Devanagari BHK as a number", () => {
    expect(parse({ bhk: "तीन BHK" }).bhk).toBe("3 BHK");
    expect(parse({ bhk: "3BHK" }).bhk).toBe("3BHK");
  });
  it("does not take the feedback button itself as the objection", () => {
    expect(parse({ objection: "Pasand nahi aayi" }).objection).toBeUndefined();
    expect(parse({ objection: "Button: Theek thi" }).objection).toBeUndefined();
    expect(parse({ objection: "price zyada hai" }).objection).toBe("price zyada hai");
  });
});
