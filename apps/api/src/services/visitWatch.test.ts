import { beforeAll, describe, expect, it } from "vitest";
import type { KippsChat } from "../lib/kipps.js";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";
let w: typeof import("./visitWatch.js");
beforeAll(async () => {
  w = await import("./visitWatch.js");
});

type Line = [role: "user" | "assistant", content: string, time: string];
const at = (time: string) => new Date(`2026-12-20T${time}Z`);
const chat = (...lines: Line[]): KippsChat => ({ phone: "919812340001", manual: false, messages: lines.map(([role, content, time]) => ({ role, content, at: at(time) })) });
const NOW = at("14:54:00");
const claims = (...lines: Line[]) => w.visitClaimsInChats([chat(...lines)], NOW).map((c) => [c.slot, c.visitAt.toISOString(), c.askedAt.toISOString()]);
const TUE = ["Tue 29 Dec, 11am", "2026-12-29T05:30:00.000Z"];

describe("visitClaimsInChats", () => {
  it("reads the slot from the live chat of 20 Dec", () => {
    expect(
      claims(
        ["user", "START", "14:53:05"],
        ["assistant", "Aapki request note kar li hai. Updates phir se bhejte rahenge.||Aapka site visit abhi Tuesday, 29 December, 11am ke liye scheduled hai. Kya aap email share karenge?", "14:53:07"],
        ["user", "Visit Tuesday 29 December 11am kar do", "14:53:24"],
        ["assistant", "Aapka site visit Tuesday, 29 December, 11am ke liye note kar liya hai.||Calendar invite bhejne ke liye apna email bata dijiye.", "14:53:26"],
      ),
    ).toEqual([[...TUE, "2026-12-20T14:53:24.000Z"]]);
  });

  it("a slot asked for again after START counts", () => {
    expect(
      claims(
        ["user", "STOP", "14:50:00"],
        ["user", "Visit Tuesday 29 December 11am kar do", "14:51:00"],
        ["assistant", "Slot note kar liya.", "14:51:05"],
        ["user", "START", "14:52:00"],
        ["user", "Visit Tuesday 29 December 11am kar do", "14:53:00"],
        ["assistant", "Slot note kar liya.", "14:53:05"],
      ),
    ).toEqual([[...TUE, "2026-12-20T14:53:00.000Z"]]);
  });

  it("'Slot note kar liya' alone means the slot the buyer just named", () => {
    expect(claims(["user", "Visit Tuesday 29 December 11am kar do", "14:53:00"], ["assistant", "Slot note kar liya.", "14:53:05"])).toEqual([[...TUE, "2026-12-20T14:53:00.000Z"]]);
  });

  it("a yes to the slot Riya offered", () => {
    expect(
      claims(
        ["assistant", "Kya aap Demo Heights ki site visit Tuesday 29 December, 11am par karna chahenge?", "14:52:00"],
        ["user", "Haan, confirm kar do", "14:53:00"],
        ["assistant", "Slot note kar liya.", "14:53:05"],
      ),
    ).toEqual([[...TUE, "2026-12-20T14:53:00.000Z"]]);
  });

  it("only a new time, the day from Riya's line", () => {
    expect(claims(["user", "11 baje kar do", "14:53:00"], ["assistant", "Aapka visit Tuesday 29 December 11am ke liye note kar liya hai.", "14:53:05"])).toHaveLength(1);
  });

  it("a weekday is read from the day it was said", () => {
    expect(claims(["user", "Saturday 4pm aaunga", "14:53:00"], ["assistant", "Aapka visit Saturday 4pm ke liye confirm hai.", "14:53:05"])[0]?.[0]).toBe("Sat 26 Dec, 4pm");
  });

  it.each<[string, Line[]]>([
    ["an offer, not a booking", [["user", "Visit Monday 28 December 4pm kar do", "14:53:00"], ["assistant", "Aapki request note kar li hai. Kya aap site visit Monday 28 December, 4pm par karna chahenge? Agar haan, toh confirm kar dijiye.", "14:53:05"]]],
    ["a refusal", [["user", "Visit Tuesday 29 December 11am kar do", "14:53:00"], ["assistant", "Visit Tuesday 29 December 11am ke liye confirm nahi hua hai.", "14:53:05"]]],
    ["an old visit she recalls, which the buyer did not ask for", [["user", "Mera visit kab hai?", "14:53:00"], ["assistant", "Aapka site visit Tuesday 29 December 11am ke liye confirm hai.", "14:53:05"]]],
    ["a different time than the buyer asked for", [["user", "Visit Monday 28 December 4pm kar do", "14:53:00"], ["assistant", "Aapka site visit Tuesday 29 December 11am ke liye confirm hai.", "14:53:05"]]],
    ["a day without a time", [["user", "Tuesday 29 December ko aaunga", "14:53:00"], ["assistant", "Aapka visit Tuesday 29 December ke liye note kar liya hai.", "14:53:05"]]],
    ["something else noted", [["user", "Tuesday 29 December 11am ko call karo", "14:53:00"], ["assistant", "Theek hai, aapka time note kar liya.", "14:53:05"]]],
    ["a line only seconds old: the save may still be on its way", [["user", "Visit Tuesday 29 December 11am kar do", "14:53:50"], ["assistant", "Slot note kar liya.", "14:53:55"]]],
    ["an old chat", [["user", "Visit Tuesday 29 December 11am kar do", "13:00:00"], ["assistant", "Slot note kar liya.", "13:00:05"]]],
    // 22 Dec live: asked for during a STOP, booked by the watch 5 min later after START and a new enquiry.
    ["a slot asked for while the buyer had said STOP, even after START", [["user", "STOP", "14:50:00"], ["assistant", "Theek hai, ab aapko message nahi aayega.", "14:50:03"], ["user", "Visit Tuesday 29 December 11am kar do", "14:51:00"], ["assistant", "Slot note kar liya.", "14:51:05"], ["user", "START", "14:52:00"], ["assistant", "Aapki enquiry phir se shuru ho gayi hai.", "14:52:05"]]],
  ])("ignores %s", (_name, lines) => expect(claims(...lines)).toEqual([]));

  it("the last word wins when the buyer changes their mind", () => {
    expect(
      claims(
        ["user", "Visit Monday 28 December 4pm kar do", "14:51:00"],
        ["assistant", "Slot note kar liya.", "14:51:05"],
        ["user", "Nahi, Tuesday 29 December 11am kar do", "14:53:00"],
        ["assistant", "Slot note kar liya.", "14:53:05"],
      ),
    ).toEqual([[...TUE, "2026-12-20T14:53:00.000Z"]]);
  });
});
