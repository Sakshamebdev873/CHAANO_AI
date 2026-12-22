import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { brochureRouter } from "./brochure.js";

const app = express().use(brochureRouter);

describe("GET /brochure", () => {
  // Kipps takes a .pdf URL out of Riya's reply (22 Dec live: "Brochure PDF:  |"), so the KB links here instead.
  it("redirects to the brochure PDF", async () => {
    const res = await request(app).get("/brochure");
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/^https:\/\/.+\.pdf$/);
  });
});
