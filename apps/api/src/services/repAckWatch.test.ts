import { describe, expect, it } from "vitest";
import type { KippsChat } from "../lib/kipps.js";
import { isRepAckTap, repTapsInChats } from "./repAckWatch.js";

const NOW = new Date("2026-12-16T16:20:00Z");
const at = (iso: string) => new Date(iso);
const REPS = new Set(["+919800000101"]);

function chat(phone: string, messages: Array<[role: string, content: string, iso: string]>): KippsChat {
  return { phone, manual: false, messages: messages.map(([role, content, iso]) => ({ role, content, at: at(iso) })) };
}

describe("isRepAckTap", () => {
  it("matches the card's button and the typed words", () => {
    expect(isRepAckTap("Button: Call kar liya")).toBe(true);
    expect(isRepAckTap("call kar liya")).toBe(true);
    expect(isRepAckTap("  Button:Call Kar Liya ✅")).toBe(true);
  });
  it("ignores other messages", () => {
    expect(isRepAckTap("Abhi call nahi kar liya")).toBe(false);
    expect(isRepAckTap("Button: Haan, details bhejo")).toBe(false);
    expect(isRepAckTap(undefined)).toBe(false);
  });
});

describe("repTapsInChats", () => {
  it("finds a rep's taps, oldest first, and leaves buyers' chats alone", () => {
    const taps = repTapsInChats(
      [
        chat("919800000101", [
          ["assistant", "A new lead has been assigned to you: Rahul", "2026-12-16T16:09:32Z"],
          ["user", "Button: Call kar liya", "2026-12-16T16:10:31Z"],
          ["assistant", "Thanks, note kar liya ✅", "2026-12-16T16:10:38Z"],
          ["user", "Button: Call kar liya", "2026-12-16T15:42:00Z"],
        ]),
        // A buyer typing the same words is not a rep ack.
        chat("919812340001", [["user", "call kar liya", "2026-12-16T16:11:00Z"]]),
      ],
      REPS,
      NOW,
    );
    expect(taps).toEqual([
      { phone: "+919800000101", at: at("2026-12-16T15:42:00Z") },
      { phone: "+919800000101", at: at("2026-12-16T16:10:31Z") },
    ]);
  });

  it("skips taps older than the max age and Riya's own words", () => {
    const taps = repTapsInChats(
      [
        chat("919800000101", [
          ["user", "Button: Call kar liya", "2026-12-16T13:00:00Z"],
          ["assistant", "Call kar liya? Badhiya", "2026-12-16T16:00:00Z"],
        ]),
      ],
      REPS,
      NOW,
    );
    expect(taps).toEqual([]);
  });
});
