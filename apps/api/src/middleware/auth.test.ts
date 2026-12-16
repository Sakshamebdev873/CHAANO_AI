import type { NextFunction, Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../env.js";
import { requireServer } from "./auth.js";

const saved = { ...env };
afterEach(() => Object.assign(env, saved));

function call(secretHeader?: string) {
  const req = { get: (h: string) => (h.toLowerCase() === "x-server-secret" ? secretHeader : undefined) };
  const res = {
    statusCode: 200,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json() {
      return res;
    },
  };
  const next = vi.fn();
  requireServer(req as unknown as Request, res as unknown as Response, next as unknown as NextFunction);
  return { status: res.statusCode, passed: next.mock.calls.length === 1 };
}

describe("requireServer (lead data, uploads, acks)", () => {
  it("refuses everything when SERVER_SECRET is unset, in development too", () => {
    Object.assign(env, { SERVER_SECRET: undefined, NODE_ENV: "development", ALLOW_INSECURE_LOCAL: false });
    expect(call()).toEqual({ status: 503, passed: false });
    expect(call("anything")).toEqual({ status: 503, passed: false });
  });

  it("is open without a secret only with ALLOW_INSECURE_LOCAL, and never in production", () => {
    Object.assign(env, { SERVER_SECRET: undefined, NODE_ENV: "development", ALLOW_INSECURE_LOCAL: true });
    expect(call().passed).toBe(true);
    Object.assign(env, { NODE_ENV: "production" });
    expect(call()).toEqual({ status: 503, passed: false });
  });

  it("checks the secret when it is set", () => {
    Object.assign(env, { SERVER_SECRET: "s".repeat(40), NODE_ENV: "development", ALLOW_INSECURE_LOCAL: true });
    expect(call()).toEqual({ status: 401, passed: false });
    expect(call("wrong")).toEqual({ status: 401, passed: false });
    expect(call("s".repeat(40)).passed).toBe(true);
  });
});
