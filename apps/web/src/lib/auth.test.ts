import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkPassword, clearFailures, isLockedOut, recordFailure, safeNextPath } from "./password";
import { SESSION_TTL_SECONDS, sessionSecret, signSession, verifySessionToken } from "./session-token";

const SECRET = "x".repeat(40);

describe("session token", () => {
  it("round-trips", () => {
    expect(verifySessionToken(signSession(SECRET), SECRET)).toBe(true);
  });

  it("rejects a token signed with another secret", () => {
    expect(verifySessionToken(signSession("y".repeat(40)), SECRET)).toBe(false);
  });

  it("rejects a tampered payload", () => {
    const [, sig] = signSession(SECRET).split(".");
    const forged = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString("base64url");
    expect(verifySessionToken(`${forged}.${sig}`, SECRET)).toBe(false);
  });

  it("expires", () => {
    const issued = Date.UTC(2026, 11, 13);
    const token = signSession(SECRET, issued);
    expect(verifySessionToken(token, SECRET, issued + (SESSION_TTL_SECONDS - 1) * 1000)).toBe(true);
    expect(verifySessionToken(token, SECRET, issued + (SESSION_TTL_SECONDS + 1) * 1000)).toBe(false);
  });

  it.each([undefined, "", "abc", "a.b.c", "....", "%%%.%%%"])("rejects junk %j", (t) => {
    expect(verifySessionToken(t, SECRET)).toBe(false);
  });
});

describe("sessionSecret", () => {
  const saved = process.env.SESSION_SECRET;
  afterEach(() => {
    process.env.SESSION_SECRET = saved;
  });
  it("refuses short secrets", () => {
    process.env.SESSION_SECRET = "short";
    expect(() => sessionSecret()).toThrow(/at least 32/);
  });
});

describe("checkPassword", () => {
  beforeEach(() => {
    process.env.DASHBOARD_PASSWORD = "chhaano-demo";
  });
  it("matches only the exact password", () => {
    expect(checkPassword("chhaano-demo")).toBe(true);
    expect(checkPassword("chhaano-dem")).toBe(false);
    expect(checkPassword("")).toBe(false);
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/dashboard/x?y=1", "/dashboard/x?y=1"],
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    [null, "/dashboard"],
  ])("%j -> %j", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe("lockout", () => {
  it("locks after 5 failures and unlocks after 10 minutes", () => {
    const ip = "203.0.113.7";
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) recordFailure(ip, t0);
    expect(isLockedOut(ip, t0)).toBe(false);
    recordFailure(ip, t0);
    expect(isLockedOut(ip, t0 + 1000)).toBe(true);
    expect(isLockedOut(ip, t0 + 10 * 60 * 1000 + 1)).toBe(false);
    clearFailures(ip);
  });
});
