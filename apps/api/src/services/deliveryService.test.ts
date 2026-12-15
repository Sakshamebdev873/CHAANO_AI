// Pure parts of the delivery check: Kipps status → verdict, Meta error → timeline text. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";

Object.assign(process.env, { DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused" });

let svc: typeof import("./deliveryService.js");
let kippsLib: typeof import("../lib/kipps.js");
beforeAll(async () => {
  svc = await import("./deliveryService.js");
  kippsLib = await import("../lib/kipps.js");
});

describe("verdict", () => {
  it.each([
    ["delivered", "delivered"],
    ["read", "delivered"],
    ["delivery_failed", "failed"],
    ["failed", "failed"],
    ["sent", null],
    ["", null],
  ])("%s → %s", (status, want) => expect(svc.verdict(status)).toBe(want));
});

describe("metaError + failureText", () => {
  it("reads the JSON string Kipps stores (seen live 14 Dec 2026)", () => {
    const raw = '[{"code": 131042, "title": "Business eligibility payment issue", "message": "Business eligibility payment issue"}]';
    const err = kippsLib.metaError(raw);
    expect(err).toEqual({ code: 131042, title: "Business eligibility payment issue" });
    expect(svc.failureText(err)).toBe("Meta 131042: Business eligibility payment issue");
  });
  it("keeps plain text and handles empty", () => {
    expect(kippsLib.metaError("boom")).toEqual({ code: null, title: "boom" });
    expect(kippsLib.metaError(null)).toBeNull();
    expect(kippsLib.metaError("")).toBeNull();
    expect(svc.failureText(null)).toBe("Meta did not deliver it");
  });
});

describe("kippsTime", () => {
  it("reads Kipps' zone-less created_at as UTC", () => {
    expect(kippsLib.kippsTime("2026-12-14T18:07:55.179871")?.toISOString()).toBe("2026-12-14T18:07:55.179Z");
  });
  it("keeps an explicit zone", () => {
    expect(kippsLib.kippsTime("2026-12-14T23:37:55+05:30")?.toISOString()).toBe("2026-12-14T18:07:55.000Z");
    expect(kippsLib.kippsTime("2026-12-14T18:07:55Z")?.toISOString()).toBe("2026-12-14T18:07:55.000Z");
  });
  it.each([null, "", "nope", 42])("%j → null", (raw) => expect(kippsLib.kippsTime(raw)).toBeNull());
});
