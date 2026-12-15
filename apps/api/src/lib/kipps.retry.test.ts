// Retry policy against a mocked fetch: reads retry, paid sends (call, workflow, template) never repeat
// unless Kipps said "429, not processed". No network, no credits.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  KIPPS_API_KEY: "test-key",
  KIPPS_BASE_URL: "https://backend.kipps.ai",
  KIPPS_VOICEBOT_ID: "voicebot-1",
  KIPPS_TRIAGE_WEBHOOK_URL: "https://backend.kipps.ai/workflow/hook/abc",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused",
});

let mod: typeof import("./kipps.js");
beforeAll(async () => {
  mod = await import("./kipps.js");
});

let calls = 0;

/** Each step is a response, or an Error to throw from fetch. retry-after: 0 keeps backoff instant. */
function mockFetch(...steps: Array<{ status: number; json?: unknown } | Error>) {
  const queue = [...steps];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      calls++;
      const next = queue.shift();
      if (!next) throw new Error("unexpected extra fetch");
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next.json ?? {}), { status: next.status, headers: { "retry-after": "0" } });
    }),
  );
}

const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

afterEach(() => {
  calls = 0;
  vi.unstubAllGlobals();
});

describe("paid POSTs are sent at most once", () => {
  it("phoneCall: a 500 is not retried (Kipps may already be dialling)", async () => {
    mockFetch({ status: 500 }, { status: 200 });
    await expect(mod.kipps.phoneCall("+919812345678")).rejects.toBeInstanceOf(mod.KippsError);
    expect(calls).toBe(1);
  });

  it("phoneCall: a timeout is not retried", async () => {
    mockFetch(timeout(), { status: 200 });
    await expect(mod.kipps.phoneCall("+919812345678")).rejects.toBeInstanceOf(mod.KippsError);
    expect(calls).toBe(1);
  });

  it("triggerWorkflow: a 503 is not retried", async () => {
    mockFetch({ status: 503 }, { status: 200 });
    await expect(mod.kipps.triggerWorkflow({ phone_number: "+919812345678" } as never)).rejects.toBeInstanceOf(mod.KippsError);
    expect(calls).toBe(1);
  });

  it("phoneCall: a 429 is retried (rejected, so nothing was sent)", async () => {
    mockFetch({ status: 429 }, { status: 200, json: { ok: true } });
    await expect(mod.kipps.phoneCall("+919812345678")).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);
  });

  it("phoneCall: connection refused is retried (the request never left)", async () => {
    mockFetch(refused(), { status: 200, json: { ok: true } });
    await expect(mod.kipps.phoneCall("+919812345678")).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);
  });
});

describe("reads still retry", () => {
  it("GET: a 500 is retried", async () => {
    mockFetch({ status: 500 }, { status: 200, json: [] });
    await expect(mod.kipps.credentialTest()).resolves.toEqual([]);
    expect(calls).toBe(2);
  });

  it("GET: a timeout is retried", async () => {
    mockFetch(timeout(), { status: 200, json: [] });
    await expect(mod.kipps.credentialTest()).resolves.toEqual([]);
    expect(calls).toBe(2);
  });
});
