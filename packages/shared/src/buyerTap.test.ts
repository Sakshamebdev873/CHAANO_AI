import { describe, expect, it } from "vitest";
import { parseBuyerTap } from "./buyerTap";

describe("parseBuyerTap", () => {
  it("maps every template button 1:1", () => {
    expect(parseBuyerTap("Button: Pahunch gaya")).toBe("arrived");
    expect(parseBuyerTap("Button: Reschedule karna hai")).toBe("reschedule");
    expect(parseBuyerTap("Button: Reschedule")).toBe("reschedule");
    expect(parseBuyerTap("Button: Haan, call karo")).toBe("call_me");
    expect(parseBuyerTap("Button: WhatsApp pe hi theek")).toBe("no_call");
    expect(parseBuyerTap("Button: Bahut achhi")).toBe("feedback_good");
    expect(parseBuyerTap("Button: Theek thi")).toBe("feedback_ok");
    expect(parseBuyerTap("Button: Pasand nahi aayi")).toBe("feedback_bad");
    expect(parseBuyerTap("Button: Haan, bhejte raho")).toBe("optin_yes");
    expect(parseBuyerTap("Button: Nahi, abhi nahi")).toBe("optin_no");
  });

  it("reads typed call requests and refusals", () => {
    expect(parseBuyerTap("mujhe call karo")).toBe("call_me");
    expect(parseBuyerTap("Call kijiye please")).toBe("call_me");
    expect(parseBuyerTap("call karo na")).toBe("call_me");
    expect(parseBuyerTap("call mat karo")).toBe("no_call");
    expect(parseBuyerTap("please don't call me")).toBe("no_call");
  });

  it("reads typed arrival", () => {
    expect(parseBuyerTap("pahunch gaya")).toBe("arrived");
    expect(parseBuyerTap("Reached")).toBe("arrived");
    expect(parseBuyerTap("abhi nahi pahunch gaya")).toBeNull();
  });

  it("ignores everything else", () => {
    expect(parseBuyerTap("price kya hai")).toBeNull();
    expect(parseBuyerTap("Button: Call kar liya")).toBeNull(); // the rep's button
    expect(parseBuyerTap("Button: Baad mein")).toBeNull();
    expect(parseBuyerTap("theek thi")).toBe("feedback_ok"); // typed exact label counts too
    expect(parseBuyerTap("Kal call karo toh achha rahega, aaj office mein meeting hai poore din aur shaam ko bhi")).toBeNull();
    expect(parseBuyerTap(undefined)).toBeNull();
  });
});

describe("STOP", () => {
  it.each(["STOP", "Button: STOP", "pls stop", "Mujhe msg mat karo ab", "मैसेज मत भेजो"])("%s", (t) => expect(parseBuyerTap(t)).toBe("stop"));
  it.each(["Brochure mat bhejo, possession kab hai wo batao", "bus stop ke paas hai?"])("%s is not a STOP", (t) => expect(parseBuyerTap(t)).toBeNull());
  it("turning down a call is not a STOP", () => expect(parseBuyerTap("please don't call me")).toBe("no_call"));
});

describe("typed text that only looks like a tap", () => {
  it.each(["invite aa gaya", "Email aa gaya thanks", "message aa gaya", "brochure pahunch gaya"])("%s is not an arrival", (t) => expect(parseBuyerTap(t)).toBeNull());
  it.each(["main pahunch gaya", "aa gaya hoon", "site par aa gaye"])("%s is an arrival", (t) => expect(parseBuyerTap(t)).toBe("arrived"));
  it.each(["kal call karo", "shaam ko call karna", "baad mein call karo", "6 baje call kijiye"])("%s is not a call right now", (t) => expect(parseBuyerTap(t)).toBeNull());
  it("reads the reminder's 'Haan, aa raha hoon'", () => expect(parseBuyerTap("Button: Haan, aa raha hoon")).toBe("coming"));
});
