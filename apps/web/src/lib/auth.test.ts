import { afterEach, describe, expect, it } from "vitest";
import {
  accountKey,
  checkSignupCode,
  clearFailures,
  clientIpFrom,
  isLockedOut,
  lockoutSize,
  recordFailure,
  safeNextPath,
  TEAM_CODE_KEY,
} from "./login-guard";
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

  it("an account locks after 5 failures whatever IP each try came from", () => {
    const key = accountKey("  Rep@Example.com ");
    const t0 = 2_000_000;
    for (let i = 0; i < 5; i++) recordFailure(key, t0);
    expect(isLockedOut(accountKey("rep@example.com"), t0 + 1)).toBe(true);
    clearFailures(key);
  });

  it("wrong team codes from everyone share one limit of 20", () => {
    const t0 = 3_000_000;
    for (let i = 0; i < 19; i++) recordFailure(TEAM_CODE_KEY, t0);
    expect(isLockedOut(TEAM_CODE_KEY, t0)).toBe(false);
    recordFailure(TEAM_CODE_KEY, t0);
    expect(isLockedOut(TEAM_CODE_KEY, t0)).toBe(true);
    clearFailures(TEAM_CODE_KEY);
  });

  it("forgets expired keys instead of growing forever", () => {
    const t0 = 4_000_000;
    for (let i = 0; i < 5001; i++) recordFailure(`ip:old-${i}`, t0);
    recordFailure("ip:new", t0 + 11 * 60 * 1000);
    expect(lockoutSize()).toBeLessThanOrEqual(5000);
    expect(isLockedOut("ip:new", t0 + 11 * 60 * 1000)).toBe(false);
    clearFailures("ip:new");
  });
});

describe("client IP for the lockout", () => {
  it("ignores what the client put on the left of X-Forwarded-For", () => {
    // Client sent "X-Forwarded-For: 1.2.3.4"; our one proxy appended the address it really saw.
    expect(clientIpFrom("1.2.3.4, 198.51.100.9", 1)).toBe("198.51.100.9");
    expect(clientIpFrom("5.6.7.8, 1.2.3.4, 198.51.100.9", 1)).toBe("198.51.100.9");
  });

  it("counts back past each trusted proxy", () => {
    expect(clientIpFrom("1.2.3.4, 198.51.100.9, 10.0.0.2", 2)).toBe("198.51.100.9");
  });

  it("has no IP when no proxy of ours sets the header", () => {
    expect(clientIpFrom("1.2.3.4", 0)).toBeNull();
    expect(clientIpFrom(null, 1)).toBeNull();
  });
});
