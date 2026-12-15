import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "../proxy";

process.env.SESSION_SECRET ??= "x".repeat(40);

describe("/intake needs a login", () => {
  it("the proxy covers /intake", () => {
    expect(config.matcher).toContain("/intake/:path*");
  });

  it("a logged-out visitor is sent to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/intake"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login?next=%2Fintake");
  });
});
