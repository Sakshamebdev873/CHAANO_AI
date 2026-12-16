// Integration tests against a real Postgres. Run with: DB_TESTS=1 pnpm test
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";

const run = process.env.DB_TESTS === "1";
const app = createApp();
const SERVER = { "X-Server-Secret": "test-server-secret" };

describe.skipIf(!run)("api (db)", () => {
  beforeEach(async () => {
    await prisma.storedFile.deleteMany();
    await prisma.escalation.deleteMany();
    await prisma.qualification.deleteMany();
    await prisma.event.deleteMany();
    await prisma.enquiry.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.user.deleteMany();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("GET /health pings the db", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, db: "up" });
  });

  it("POST /api/leads creates, then merges the same phone from another source", async () => {
    const first = await request(app).post("/api/leads").set(SERVER).send({ phone: "+91 98123 45678", firstName: "Rahul", source: "99acres", consent: true });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ phone: "+919812345678", created: true, enquiryCount: 1, stage: "NEW", kipps: "skipped:not_configured" });

    const second = await request(app).post("/api/leads").set(SERVER).send({ phone: "09812345678", source: "magicbricks", project: "Skyline" });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ duplicate: true, enquiryCount: 2 });

    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812345678" }, include: { enquiries: true } });
    expect(lead.sources).toEqual(["99acres", "magicbricks"]);
    expect(lead.firstName).toBe("Rahul");
    expect(lead.project).toBe("Demo Heights"); // always our one project; "Skyline" stays in the enquiry's raw row
    expect(lead.enquiries).toHaveLength(2);
  });

  it("concurrent posts for one phone still give one lead", async () => {
    await Promise.all(
      Array.from({ length: 4 }, (_, i) => request(app).post("/api/leads").set(SERVER).send({ phone: "9812345679", source: `s${i}` })),
    );
    const lead = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812345679" } });
    expect(lead.enquiryCount).toBe(4);
  });

  it("does not sync leads without consent", async () => {
    const res = await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345670" });
    expect(res.body.kipps).toBe("skipped:no_consent");
  });

  it("marks fake numbers as junk and rejects invalid ones", async () => {
    const fake = await request(app).post("/api/leads").set(SERVER).send({ phone: "9999999999" });
    expect(fake.status).toBe(201);
    expect(fake.body).toMatchObject({ stage: "JUNK", junkReason: "fake_number", kipps: "skipped:junk" });

    const invalid = await request(app).post("/api/leads").set(SERVER).send({ phone: "12345" });
    expect(invalid.status).toBe(422);
  });

  it("400s on a missing phone", async () => {
    const res = await request(app).post("/api/leads").set(SERVER).send({ firstName: "x" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
  });

  it("POST /api/leads/upload dedupes inside the file and against the db", async () => {
    await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345601", source: "form" });
    const csv = [
      "Name,Phone,Source",
      "A,9812345601,99acres", // merges with the db row
      "B,9812345602,99acres",
      "B again,+91 98123 45602,magicbricks", // dup inside the file
      "test,9812345603,meta", // junk: test entry
      "C,12345,meta", // rejected: invalid
    ].join("\n");
    const res = await request(app).post("/api/leads/upload").set(SERVER).field("consent", "yes").attach("file", Buffer.from(csv), "leads.csv");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rows: 5, uniquePhones: 3, duplicatesInFile: 1, created: 2, merged: 1, junk: 1, kippsQueued: 2 });
    expect(res.body.rejected).toEqual([{ row: 6, reason: "invalid_phone" }]);

    const b = await prisma.lead.findUniqueOrThrow({ where: { phone: "+919812345602" } });
    expect(b.enquiryCount).toBe(2);
    expect(b.sources).toEqual(["99acres", "magicbricks"]);
    expect(b.consentAt).not.toBeNull();
  });

  it("GET /api/leads lists and GET /api/leads/:id shows the trace", async () => {
    const created = await request(app).post("/api/leads").set(SERVER).send({ phone: "9812345604", firstName: "Asha" });
    const list = await request(app).get("/api/leads").set(SERVER).query({ q: "asha" });
    expect(list.body.leads).toHaveLength(1);
    const detail = await request(app).get(`/api/leads/${created.body.leadId}`).set(SERVER);
    expect(detail.body.lead.events.map((e: { type: string }) => e.type)).toEqual(["lead.created", "kipps.skipped"]);
  });

  it("lead PII routes need the server secret", async () => {
    expect((await request(app).get("/api/leads")).status).toBe(401);
    expect((await request(app).get("/api/leads").set("X-Server-Secret", "wrong")).status).toBe(401);
    expect((await request(app).post("/api/leads/upload").attach("file", Buffer.from("phone\n9812345678"), "x.csv")).status).toBe(401);
  });

  describe("auth", () => {
    const signup = (body: object) => request(app).post("/api/auth/signup").set(SERVER).send(body);
    const login = (body: object) => request(app).post("/api/auth/login").set(SERVER).send(body);

    it("signs up, then logs in with the same email in any case", async () => {
      const res = await signup({ name: "Saksham", email: "  Broker@Example.com ", password: "s3cret-pass" });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ name: "Saksham", email: "broker@example.com" });
      expect(JSON.stringify(res.body)).not.toContain("scrypt");

      const ok = await login({ email: "BROKER@example.com", password: "s3cret-pass" });
      expect(ok.status).toBe(200);
      expect(ok.body.user.id).toBe(res.body.user.id);
    });

    it("refuses a second account for the same email", async () => {
      await signup({ name: "A", email: "a@example.com", password: "password-1" });
      const dup = await signup({ name: "B", email: "A@example.com", password: "password-2" });
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("email_taken");
    });

    it("gives the same 401 for a wrong password and an unknown email", async () => {
      await signup({ name: "A", email: "a@example.com", password: "password-1" });
      const wrong = await login({ email: "a@example.com", password: "password-2" });
      const unknown = await login({ email: "nobody@example.com", password: "password-1" });
      expect([wrong.status, unknown.status]).toEqual([401, 401]);
      expect(wrong.body).toEqual(unknown.body);
    });

    it("validates input", async () => {
      expect((await signup({ name: "A", email: "not-an-email", password: "password-1" })).status).toBe(400);
      expect((await signup({ name: "A", email: "a@example.com", password: "short" })).status).toBe(400);
    });

    it("only answers the Next.js server", async () => {
      const res = await request(app).post("/api/auth/login").send({ email: "a@example.com", password: "password-1" });
      expect(res.status).toBe(401);
    });
  });

  it("hooks need the shared secret", async () => {
    expect((await request(app).post("/hooks/kipps/ping").send({})).status).toBe(401);
    const ok = await request(app).post("/hooks/kipps/ping").set("X-Chhaano-Secret", "test-secret").send({ hi: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.echo).toEqual({ hi: 1 });
  });
});
