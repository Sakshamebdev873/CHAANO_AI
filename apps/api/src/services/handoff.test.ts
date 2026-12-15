// The agent's free-text handoff reason → one of our four reasons. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";

Object.assign(process.env, { DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused" });

let handoffReason: typeof import("./escalationService.js").handoffReason;
beforeAll(async () => {
  ({ handoffReason } = await import("./escalationService.js"));
});

describe("handoffReason", () => {
  it.each([
    ["asked_human", "asked_human"],
    ["negotiation", "negotiation"],
    ["buyer wants a discount", "negotiation"],
    ["rate thoda kam karo", "negotiation"],
    ["kisi insaan se baat karao", "asked_human"],
    ["wants to talk to a real person", "asked_human"],
    ["buyer is angry about spam", "angry"],
    ["bahut gussa hai", "angry"],
    ["", "other"],
    [undefined, "other"],
    ["something else", "other"],
  ])("%s → %s", (raw, want) => {
    expect(handoffReason(raw)).toBe(want);
  });
});
