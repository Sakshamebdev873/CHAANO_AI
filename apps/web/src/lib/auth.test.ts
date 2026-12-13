import { afterEach, describe, expect, it } from "vitest";
import { checkSignupCode, clearFailures, isLockedOut, recordFailure, safeNextPath } from "./login-guard";
import { SESSION_TTL_SECONDS, sessionSecret, signSession, verifySessionToken } from "./session-token";

const SECRET = "x".repeat(40);
const USER = { id: "usr_1", name: "Saksham" };

describe("session token", () => {
  it("round-trips the user", () => {
    expect(verifySessionToken(signSession(SECRET, USER), SECRET)).toEqual(USER);
  });

  it("rejects a token signed with another secret", () => {
    expect(verifySessionToken(signSession("y".repeat(40), USER), SECRET)).toBeNull();
  });

  it("rejects a payload swapped to another user", () => {
    const [, sig] = signSession(SECRET, USER).split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "usr_admin", name: "Admin", exp: 9_999_999_999 })).toString("base64url");
    expect(verifySessionToken(`${forged}.${sig}`, SECRET)).toBeNull();
  });

  it("expires", () => {
    const issued = Date.UTC(2026, 11, 13);
    const token = signSession(SECRET, USER, issued);
    expect(verifySessionToken(token, SECRET, issued + (SESSION_TTL_SECONDS - 1) * 1000)).toEqual(USER);
    expect(verifySessionToken(token, SECRET, issued + (SESSION_TTL_SECONDS + 1) * 1000)).toBeNull();
  });

  it.each([undefined, "", "abc", "a.b.c", "....", "%%%.%%%"])("rejects junk %j", (t) => {
    expect(verifySessionToken(t, SECRET)).toBeNull();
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

describe("checkSignupCode", () => {
  const saved = process.env.SIGNUP_CODE;
  afterEach(() => {
    process.env.SIGNUP_CODE = saved;
  });
  it("accepts the exact code, ignoring surrounding spaces", () => {
    process.env.SIGNUP_CODE = "skyline-team";
    expect(checkSignupCode("skyline-team")).toBe("ok");
    expect(checkSignupCode("  skyline-team ")).toBe("ok");
    expect(checkSignupCode("skyline")).toBe("wrong");
    expect(checkSignupCode("")).toBe("wrong");
  });
  it("is closed when no code is configured", () => {
    delete process.env.SIGNUP_CODE;
    expect(checkSignupCode("anything")).toBe("closed");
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
