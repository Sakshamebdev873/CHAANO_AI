// The intake POST lives behind the dashboard login now: Express takes it only from the Next.js server.
// Without this, anyone could post any phone number with consent ticked and start a paid WhatsApp flow.
// No DB: requireServer answers before any query.
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";

const app = createApp();

describe("POST /api/leads", () => {
  it("refuses a browser post without the server secret", async () => {
    const res = await request(app).post("/api/leads").send({ phone: "+91 98123 45678", consent: true });
    expect(res.status).toBe(401);
  });
});
