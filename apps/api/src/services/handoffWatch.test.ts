import { describe, expect, it } from "vitest";
import type { KippsChat } from "../lib/kipps.js";
import { handoffsInChats } from "./handoffWatch.js";

const LINE = "Main hamare property expert ko jod rahi hoon, woh isi chat mein jaldi reply karenge.";
const NOW = new Date("2026-12-15T19:00:00Z");
const at = (iso: string) => new Date(iso);

function chat(phone: string, messages: Array<[role: string, content: string, iso: string]>): KippsChat {
  return { phone, manual: false, messages: messages.map(([role, content, iso]) => ({ role, content, at: at(iso) })) };
}

describe("handoffsInChats", () => {
  it("finds Riya's handoff line and keeps what the buyer said just before it", () => {
    const seen = handoffsInChats(
      [
        chat("919812345601", [
          ["user", "RERA number kya hai?", "2026-12-15T18:39:07Z"],
          ["assistant", "P52100000000", "2026-12-15T18:39:16Z"],
          ["user", "Mujhe kisi insaan se baat karni hai", "2026-12-15T18:51:58Z"],
          ["assistant", LINE, "2026-12-15T18:52:01Z"],
        ]),
      ],
      NOW,
    );
    expect(seen).toEqual([{ phone: "919812345601", at: at("2026-12-15T18:52:01Z"), note: "Mujhe kisi insaan se baat karni hai" }]);
  });

  it("uses the latest line when Riya said it twice", () => {
    const [seen] = handoffsInChats(
      [
        chat("919812345601", [
          ["user", "insaan se baat karao", "2026-12-15T18:43:18Z"],
          ["assistant", LINE, "2026-12-15T18:43:20Z"],
          ["user", "Button: rate kam karo", "2026-12-15T18:51:58Z"],
          ["assistant", LINE, "2026-12-15T18:52:01Z"],
        ]),
      ],
      NOW,
    );
    expect(seen).toMatchObject({ at: at("2026-12-15T18:52:01Z"), note: "rate kam karo" });
  });

  it("ignores old lines, the buyer typing the sentence, and chats without one", () => {
    const seen = handoffsInChats(
      [
        chat("911111111111", [["assistant", LINE, "2026-12-15T15:00:00Z"]]),
        chat("912222222222", [["user", LINE, "2026-12-15T18:55:00Z"]]),
        chat("913333333333", [["assistant", "Possession December 2028 hai.", "2026-12-15T18:55:00Z"]]),
      ],
      NOW,
    );
    expect(seen).toEqual([]);
  });

  it("works without a buyer message before the line (no note)", () => {
    const [seen] = handoffsInChats([chat("919812345601", [["assistant", LINE, "2026-12-15T18:58:00Z"]])], NOW);
    expect(seen).toEqual({ phone: "919812345601", at: at("2026-12-15T18:58:00Z") });
  });
});
