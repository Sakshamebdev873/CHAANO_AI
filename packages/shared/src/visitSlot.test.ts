import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone";
import { cut, namesVisitTime, qualificationPayloadSchema } from "./qualification";

describe("namesVisitTime: only a day or a time is a visit", () => {
  it.each(["Sunday", "Sun 11am", "kal 4 baje", "kal shaam ko", "weekend pe", "Ravivar 11 baje", "parso subah", "20/12 4pm", "2026-12-20 16:00", "Sat 19 Dec, 11am", "Sunday nahi, Monday 11am", "रविवार 11 बजे"])("yes: %s", (t) =>
    expect(namesVisitTime(t)).toBe(true));
  it.each(["pata nahi", "jab time mile", "nahi aa sakta", "baad mein batata hoon", "kal bataunga", "Sunday nahi aa sakta", "wife se puch ke bataunga", "no", "later", "not sure", "soch ke bataenge", "will let you know"])("no: %s", (t) =>
    expect(namesVisitTime(t)).toBe(false));
  it("the payload drops a slot that names no time", () => {
    expect(qualificationPayloadSchema.parse({ phone: "9812345678", visit_slot: "pata nahi" }).visit_slot).toBeUndefined();
  });
});

describe("text edges", () => {
  it("never cuts an emoji in half (Postgres refuses it in JSON)", () => {
    expect(cut("ab🏠", 3)).toBe("ab");
    expect(cut("ab🏠", 4)).toBe("ab🏠");
  });
  it("reads a phone typed with Hindi digits", () => {
    expect(normalizePhone("९८२२०११००४")).toMatchObject({ ok: true, e164: "+919822011004" });
  });
});
