import { describe, expect, it } from "vitest";
import { junkPrecheck, leadInputSchema, normalizePhone } from "./index.js";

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
