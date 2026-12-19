// Family loop: tokens, weekend slots, when Riya offers the link, the page, the contact tag, the score. No DB, no network.
import { FAMILY_DECISION, scoreLead, signalsFromQualification, qualificationPayloadSchema } from "@chhaano/shared";
import { beforeAll, describe, expect, it } from "vitest";
import type { Lead } from "../generated/prisma/client.js";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let fam: typeof import("./familyService.js");
let page: typeof import("./familyPage.js");
let esc: typeof import("./escalationService.js");
let follow: typeof import("./followUpService.js");
let leads: typeof import("./leadService.js");
let hooks: typeof import("../routes/hooks.js");
beforeAll(async () => {
  fam = await import("./familyService.js");
  page = await import("./familyPage.js");
  esc = await import("./escalationService.js");
  follow = await import("./followUpService.js");
  leads = await import("./leadService.js");
  hooks = await import("../routes/hooks.js");
});

describe("family token", () => {
  it("round-trips, and a tampered, empty or ack token does not open it", () => {
    const t = fam.familyToken("cl_lead_1");
    expect(fam.verifyFamilyToken(t)).toBe("cl_lead_1");
    expect(fam.verifyFamilyToken(`${t}x`)).toBeUndefined();
    expect(fam.verifyFamilyToken(`cl_lead_2.${t.split(".")[1]}`)).toBeUndefined();
    expect(fam.verifyFamilyToken("")).toBeUndefined();
    expect(fam.verifyFamilyToken(`${t}.extra`)).toBeUndefined();
    expect(fam.verifyFamilyToken(esc.ackToken("cl_lead_1"))).toBeUndefined();
    expect(esc.verifyAckToken(t)).toBeUndefined();
  });

  it("the link is built on PUBLIC_API_ORIGIN", () => {
    expect(fam.familyUrl("cl_lead_1")).toBe(`https://family.test/f/${fam.familyToken("cl_lead_1")}`);
  });
});

describe("weekendSlots (IST)", () => {
  it.each([
    ["Wed 16 Dec 2026, 10:00 IST", "2026-12-16T04:30:00Z", ["Sat 19 Dec, 11am", "Sun 20 Dec, 11am"]],
    ["Fri 18 Dec, 23:00 IST", "2026-12-18T17:30:00Z", ["Sat 19 Dec, 11am", "Sun 20 Dec, 11am"]],
    ["Sat 19 Dec, 01:30 IST (still Fri in UTC)", "2026-12-18T20:00:00Z", ["Sun 20 Dec, 11am", "Sat 26 Dec, 11am"]],
    ["Sun 20 Dec", "2026-12-20T06:00:00Z", ["Sat 26 Dec, 11am", "Sun 27 Dec, 11am"]],
    ["Thu 31 Dec (year rolls over)", "2026-12-31T06:00:00Z", ["Sat 2 Jan, 11am", "Sun 3 Jan, 11am"]],
  ])("%s", (_name, iso, want) => {
    expect(fam.weekendSlots(new Date(iso))).toEqual(want);
  });

  it("the visit parser reads both slots as 11am IST on the right day", () => {
    const now = new Date("2026-12-31T06:00:00Z");
    const [sat, sun] = fam.weekendSlots(now);
    expect(follow.parseVisitSlot(sat, now)?.toISOString()).toBe("2027-01-02T05:30:00.000Z");
    expect(follow.parseVisitSlot(sun, now)?.toISOString()).toBe("2027-01-03T05:30:00.000Z");
  });
});

describe("shouldOfferFamily", () => {
  const base = {
    decisionMakerText: "wife se puchna padega",
    visitSlot: undefined,
    tier: "WARM" as const,
    stage: "WARM" as const,
    leadDecisionMaker: null,
    alreadyOffered: false,
  };
  it("offers when the buyer says the family decides", () => {
    expect(fam.shouldOfferFamily(base)).toBe(true);
    expect(fam.shouldOfferFamily({ ...base, decisionMakerText: "papa decide karenge" })).toBe(true);
    expect(fam.shouldOfferFamily({ ...base, decisionMakerText: "beta ke liye le raha hoon" })).toBe(true);
  });
  it("does not offer when they decide alone or come together", () => {
    expect(fam.shouldOfferFamily({ ...base, decisionMakerText: "main khud decide karunga" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, decisionMakerText: "wife ke saath aayenge" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, decisionMakerText: undefined })).toBe(false);
  });
  it("never twice, never to junk / opted-out / booked leads, never after the family answered", () => {
    expect(fam.shouldOfferFamily({ ...base, alreadyOffered: true })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, tier: "JUNK" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, stage: "OPTOUT" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, stage: "VISIT_BOOKED" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, visitSlot: "Sat 19 Dec, 11am" })).toBe(false);
    expect(fam.shouldOfferFamily({ ...base, leadDecisionMaker: FAMILY_DECISION })).toBe(false);
  });
});

describe("what Riya is told", () => {
  it("the family step replaces the usual next steps and carries the link", () => {
    const msg = fam.familyMessage("https://family.test/f/abc.def");
    expect(msg).toContain("https://family.test/f/abc.def");
    expect(msg).toContain("forward");
    const next = hooks.nextStep("WARM", {}, msg);
    expect(next).toContain("word for word");
    expect(next).toContain("https://family.test/f/abc.def");
    expect(next).not.toContain("offer a visit slot");
  });
  it("without a family message nothing changes", () => {
    expect(hooks.nextStep("WARM", {})).toContain("offer a visit slot");
    expect(hooks.nextStep("JUNK", {}, "x")).toBe("junk: thank them politely and close the chat");
  });
});

describe("family page", () => {
  const token = "cl_lead_1.sig";
  it("choose: two slot buttons posting to the visit route, the open beacon, the name escaped", () => {
    const html = page.renderFamilyPage(token, { state: "choose", firstName: "<b>Priya</b>", slots: ["Sat 19 Dec, 11am", "Sun 20 Dec, 11am"] });
    expect(html).toContain('action="/f/cl_lead_1.sig/visit"');
    expect(html).toContain('value="Sat 19 Dec, 11am"');
    expect(html).toContain('value="Sun 20 Dec, 11am"');
    expect(html).toContain('src="/f/assets/family.js"');
    expect(html).toContain("&lt;b&gt;Priya&lt;/b&gt; ji ne");
    expect(html).not.toContain("<b>Priya</b>");
    expect(html).not.toMatch(/<script>(?!<\/script>)/); // no inline script: helmet's CSP would block it
  });
  it("join: one button when the visit is already booked", () => {
    const html = page.renderFamilyPage(token, { state: "join", firstName: null, slot: "Sat 19 Dec, 11am" });
    expect(html).toContain('name="join"');
    expect(html).toContain("Aapke ghar se kisi ne share kiya");
  });
  it("done and closed: no visit buttons, no beacon; closed shows no name and takes no questions", () => {
    const done = page.renderFamilyPage(token, { state: "done", firstName: "Priya", slot: "Sat 19 Dec, 11am" });
    expect(done).toContain("Dhanyavaad");
    expect(done).not.toContain('/visit"');
    expect(done).toContain('/ask"');
    expect(done).not.toContain("family.js");
    const closed = page.renderFamilyPage(token, { state: "closed" });
    expect(closed).not.toContain("<button");
    expect(closed).not.toContain("ji ne");
  });
});

describe("Kipps tag", () => {
  const lead = (over: Partial<Lead>) => ({ tier: null, stage: "QUALIFYING", visitSlotText: null, visitSlot: null, ...over }) as unknown as Lead;
  it("family-engaged once the family answered", () => {
    expect(leads.contactTags(lead({ decisionMaker: FAMILY_DECISION }))).toContain("family-engaged");
    expect(leads.contactTags(lead({ decisionMaker: "wife se puchna padega" }))).not.toContain("family-engaged");
  });
});

describe("score: the demo buyer, before and after the family answers", () => {
  const chat = {
    phone: "+919812340001",
    bhk: "3 BHK",
    locality: "Wakad",
    budget: "80L–1.2Cr",
    timeline: "2 mahine",
    loan_status: "own funds",
    decision_maker: "wife se puchna padega",
    answers: 5,
    reply_minutes: 2,
  };
  const score = (q: Record<string, unknown>) => scoreLead(signalsFromQualification(qualificationPayloadSchema.parse(q), { source: "form" }));

  it("the family line alone is 5/10 and the lead is not HOT", () => {
    const r = score(chat);
    expect(r.signals.find((s) => s.key === "decision")?.points).toBe(5);
    expect(r.tier).not.toBe("HOT");
  });
  it("the family's slot makes it 10/10 and HOT", () => {
    const r = score({ ...chat, decision_maker: FAMILY_DECISION, visit_slot: "Sat 19 Dec, 11am" });
    expect(r.signals.find((s) => s.key === "decision")?.points).toBe(10);
    expect(r.tier).toBe("HOT");
  });
});
