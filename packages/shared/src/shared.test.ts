import { describe, expect, it } from "vitest";
import { junkPrecheck, leadInputSchema, normalizePhone, parseBudgetInr, toKippsSource } from "./index";

describe("normalizePhone", () => {
  it.each([
    ["+91 98123 45678", "+919812345678"],
    ["098123 45678", "+919812345678"],
    ["9812345678", "+919812345678"],
    ["919812345678", "+919812345678"],
    ["98123-45678", "+919812345678"],
    [9812345678, "+919812345678"],
    ["9812345678.0", "+919812345678"],
    ["0091 98123 45678", "+919812345678"],
  ])("%s -> %s", (raw, expected) => {
    const r = normalizePhone(raw);
    expect(r.ok && r.e164).toBe(expected);
  });

  it("rejects empty and garbage", () => {
    expect(normalizePhone("")).toEqual({ ok: false, reason: "empty" });
    expect(normalizePhone(undefined)).toEqual({ ok: false, reason: "empty" });
    expect(normalizePhone("abc")).toEqual({ ok: false, reason: "invalid" });
    expect(normalizePhone("12345")).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("junkPrecheck", () => {
  it("passes a real-looking mobile", () => {
    expect(junkPrecheck({ phone: "9812345678", firstName: "Rahul" })).toEqual({ isJunk: false, e164: "+919812345678" });
  });
  it("flags invalid numbers", () => {
    expect(junkPrecheck({ phone: "12345" })).toMatchObject({ isJunk: true, reason: "invalid_phone" });
  });
  it("flags repeated-digit numbers", () => {
    expect(junkPrecheck({ phone: "9999999999" })).toMatchObject({ isJunk: true, reason: "fake_number" });
  });
  it("flags test names", () => {
    expect(junkPrecheck({ phone: "9812345678", firstName: "test" })).toMatchObject({ isJunk: true, reason: "test_entry" });
    expect(junkPrecheck({ phone: "9812345678", firstName: "asdfff" })).toMatchObject({ isJunk: true, reason: "test_entry" });
  });
  it("flags landlines (WhatsApp needs a mobile)", () => {
    expect(junkPrecheck({ phone: "011 2345 6789" })).toMatchObject({ isJunk: true, reason: "not_mobile" });
  });
});

describe("leadInputSchema", () => {
  it("defaults source and consent, drops empty strings", () => {
    const r = leadInputSchema.parse({ phone: 9812345678, firstName: "", project: "Skyline" });
    expect(r).toMatchObject({ phone: "9812345678", source: "form", consent: false, project: "Skyline" });
    expect(r.firstName).toBeUndefined();
  });
  it("requires a phone", () => {
    expect(leadInputSchema.safeParse({ phone: "  " }).success).toBe(false);
  });
});

describe("junkPrecheck fake runs", () => {
  it("flags 9876543210", () => {
    expect(junkPrecheck({ phone: "9876543210" })).toMatchObject({ isJunk: true, reason: "fake_number" });
  });
});

describe("parseBudgetInr", () => {
  it.each([
    ["80L", 8_000_000],
    ["80 lakh", 8_000_000],
    ["1.2 Cr", 12_000_000],
    ["₹75,00,000", 7_500_000],
    ["60-80L", 8_000_000],
    ["80 lakh – 1 crore", 10_000_000],
    ["Rs. 95 lakhs", 9_500_000],
    ["डेढ़ करोड़", 15_000_000],
    ["अस्सी लाख", 8_000_000],
    ["साढ़े तीन करोड़", 35_000_000],
    ["dedh crore", 15_000_000],
    ["ढाई करोड़", 25_000_000],
    ["१.२ करोड़", 12_000_000],
    // review fixes (15 Dec)
    ["80 lakh, 3 BHK", 8_000_000],
    ["around 80 lakh for 1200 sqft", 8_000_000],
    ["budget 80 lakhs till dec 2025", 8_000_000],
    ["1 crore 20 lakh", 12_000_000],
    ["1 cr 20 lakh", 12_000_000],
    ["80-90", 9_000_000],
    ["90", 9_000_000],
    ["1 karod", 10_000_000],
    ["2 crs", 20_000_000],
  ])("%s -> %d", (raw, expected) => {
    expect(parseBudgetInr(raw)).toBe(expected);
  });

  it("returns undefined when there is no number", () => {
    expect(parseBudgetInr("flexible")).toBeUndefined();
    expect(parseBudgetInr("")).toBeUndefined();
    expect(parseBudgetInr(undefined)).toBeUndefined();
  });

  it("rejects absurd amounts (over 100 Cr)", () => {
    expect(parseBudgetInr("999999999999999999999 cr")).toBeUndefined();
  });
});

describe("toKippsSource", () => {
  it("maps lead sources onto the Kipps enum", () => {
    expect(toKippsSource("csv")).toBe("CSV");
    expect(toKippsSource("excel")).toBe("CSV");
    expect(toKippsSource("meta")).toBe("META_ADS");
    expect(toKippsSource("99acres")).toBe("MANUAL");
    expect(toKippsSource(undefined)).toBe("MANUAL");
  });
});
