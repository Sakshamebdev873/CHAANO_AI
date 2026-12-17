import { describe, expect, it } from "vitest";
import { objectionText, parseObjection } from "./objection";

describe("parseObjection", () => {
  it.each([
    ["bahut mehenga hai", "price"],
    ["flat chhota laga", "size"],
    ["office se door hai", "location"],
    ["loan nahi milega", "loan"],
    ["possession late hai", "possession"],
    ["bas aise hi", "other"],
  ])("%s → %s", (text, cat) => {
    expect(parseObjection(text)).toBe(cat);
  });
  it("nothing said: undefined", () => {
    expect(parseObjection("  ")).toBeUndefined();
    expect(parseObjection(null)).toBeUndefined();
  });
  it("saves category and words on one line", () => {
    expect(objectionText("bahut\nmehenga hai")).toBe("price: bahut mehenga hai");
  });
});
