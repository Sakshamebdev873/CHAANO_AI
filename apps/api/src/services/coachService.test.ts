import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../env.js";
import { prisma } from "../lib/prisma.js";
import { buildCoach, type CoachLead, coachPrompt, inventedNumbers, parseCoach, rulesCoach, scrub } from "./coachService.js";

const lead: CoachLead = {
  firstName: "Rahul Sharma",
  phone: "+919812345678",
  budget: "1.1 Cr",
  bhk: "3",
  location: "Wakad",
  timelineMonths: 2,
  loanStatus: "checking",
  purpose: null,
  decisionMaker: "wife ke saath",
  visitSlotText: "Sunday 11am",
  visitFeedback: null,
  objection: null,
  affordability: "no",
  downPaymentGapInr: 600000,
};

describe("scrub: nothing that names the buyer leaves for the LLM", () => {
  it("takes out the name, phone numbers, emails and links", () => {
    const out = scrub("Main Rahul, number 98123 45678 ya +91-9812345678, mail rahul.s@gmail.com, link https://x.ngrok-free.dev/f/abc.def", lead.firstName);
    expect(out).not.toMatch(/rahul|98123|9812345678|gmail|ngrok|abc\.def/i);
    expect(out).toContain("{{NAME}}");
  });

  it("keeps budgets and dates", () => {
    expect(scrub("budget 11000000, visit 2026-12-21 11am, income 1,20,000", "Rahul")).toBe("budget 11000000, visit 2026-12-21 11am, income 1,20,000");
  });

  it("works without a name and with regex characters in it", () => {
    expect(scrub("3 BHK chahiye", null)).toBe("3 BHK chahiye");
    expect(scrub("main A+ (B) hoon", "A+ (B)")).not.toContain("A+");
  });
});

describe("coachPrompt", () => {
  const prompt = coachPrompt(lead, [{ role: "user", text: "Rahul bol raha hoon 9812345678, wife se puchna padega" }], ["Builder ne pehle kaunse project diye? Rahul"]);

  it("carries the saved answers, the project facts and the chat, but no name or number", () => {
    expect(prompt).toContain("1.1 Cr");
    expect(prompt).toContain("wife se puchna padega");
    expect(prompt).toContain("Dec 2028");
    expect(prompt).toContain("kaunse project");
    expect(prompt).not.toMatch(/rahul|sharma|9812345678/i);
  });
});

describe("inventedNumbers", () => {
  it("finds a number the prompt never had", () => {
    expect(inventedNumbers("Aapko 5% discount milega", "10:80:10 plan, booking pe 10%")).toEqual(["5"]);
    expect(inventedNumbers("Booking pe sirf 10%", "10:80:10 plan, booking pe 10%")).toEqual([]);
  });
  it("reads 1,20,000 and 120000 as one number", () => {
    expect(inventedNumbers("₹1,20,000", "income 120000")).toEqual([]);
  });
});

describe("parseCoach", () => {
  const source = "10:80:10 plan, booking pe sirf 10%. 3 BHK";
  const good = {
    opener: "{{NAME}} ji, 3 BHK ke liye baat karni thi.",
    wants: ["3 BHK"],
    blockers: [{ point: "Down payment", say: "Booking pe sirf 10%" }],
    ask: ["Loan pre-approved hai?"],
  };

  it("puts the name back", () => {
    expect(parseCoach(JSON.stringify(good), source, "Rahul Sharma")?.opener).toBe("Namaste Rahul ji, Demo Heights se call kiya hai. 3 BHK ke liye baat karni thi.");
  });

  it("drops a line with an invented number and keeps the rest", () => {
    const c = parseCoach(JSON.stringify({ ...good, blockers: [...good.blockers, { point: "Price", say: "7% discount de denge" }] }), source, "Rahul");
    expect(c?.blockers).toEqual(good.blockers);
  });

  it("drops a promise of a discount even without a number", () => {
    const c = parseCoach(JSON.stringify({ ...good, blockers: [{ point: "Price", say: "Special discount de denge" }] }), source, "Rahul");
    expect(c?.blockers).toEqual([]);
  });

  it("gives null for a bad answer or a bad opener, so the caller falls back", () => {
    expect(parseCoach("not json", source, "Rahul")).toBeNull();
    expect(parseCoach("{}", source, "Rahul")).toBeNull();
    expect(parseCoach(JSON.stringify({ ...good, opener: "Sirf 99 lakh mein" }), source, "Rahul")).toBeNull();
  });
});

describe("rulesCoach: no LLM needed", () => {
  it("builds a usable sheet from the saved fields", () => {
    const c = rulesCoach(lead);
    expect(c.opener).toContain("Rahul ji");
    expect(c.opener).toContain("Sunday 11am");
    expect(c.blockers.map((b) => b.point).join(" ")).toContain("₹6L");
    expect(c.wants.join(" ")).toContain("3 BHK");
  });

  it("works for a lead with nothing saved", () => {
    const c = rulesCoach({ phone: "+919812345678" });
    expect(c.opener).toBeTruthy();
    expect(c.ask.length).toBeGreaterThan(0);
  });
});

// Run with: DB_TESTS=1 (on PGlite, never on the Neon dev DB: it wipes the lead tables).
describe.skipIf(process.env.DB_TESTS !== "1")("buildCoach (db)", { timeout: 30_000 }, () => {
  const saved = { llm: env.LLM_API_KEY, gemini: env.GEMINI_API_KEY, kipps: env.KIPPS_API_KEY };
  beforeEach(async () => {
    Object.assign(env, { LLM_API_KEY: undefined, GEMINI_API_KEY: undefined, KIPPS_API_KEY: undefined });
    await prisma.event.deleteMany();
    await prisma.lead.deleteMany();
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    Object.assign(env, { LLM_API_KEY: saved.llm, GEMINI_API_KEY: saved.gemini, KIPPS_API_KEY: saved.kipps });
    await prisma.$disconnect();
  });
  const create = (data: object = {}) => prisma.lead.create({ data: { phone: "+919812347001", firstName: "Rahul", bhk: "3", tier: "HOT", leadScore: 80, ...data } });
  const answerWith = (body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] }))));

  it("without a key: the saved-fields sheet, kept on the timeline", async () => {
    const lead = await create();
    expect(await buildCoach(lead.id)).toMatchObject({ source: "rules" });
    expect(await prisma.event.count({ where: { leadId: lead.id, type: "coach.prepared" } })).toBe(1);
  });

  it("with a key: the LLM's words, and the score and tier stay as they were", async () => {
    env.LLM_API_KEY = "test";
    answerWith({ opener: "{{NAME}} ji, 3 BHK ke liye call kiya." });
    const lead = await create();
    expect(await buildCoach(lead.id)).toMatchObject({ source: "llm", opener: "Namaste Rahul ji, Demo Heights se call kiya hai. 3 BHK ke liye call kiya." });
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ tier: "HOT", leadScore: 80 });
  });

  it("falls back when the LLM is down", async () => {
    env.LLM_API_KEY = "test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 503 })));
    expect(await buildCoach((await create()).id)).toMatchObject({ source: "rules" });
  });

  it("prepares no call to a buyer who said STOP, or to junk", async () => {
    const lead = await create({ stage: "OPTOUT" });
    expect(await buildCoach(lead.id)).toBe("optout");
    await prisma.lead.update({ where: { id: lead.id }, data: { stage: "JUNK" } });
    expect(await buildCoach(lead.id)).toBe("junk");
    expect(await buildCoach("nope")).toBe("not_found");
  });
});

describe("the greeting is ours, never the LLM's", () => {
  const answer = (opener: string, extra = {}) => JSON.stringify({ opener, ...extra });
  it("puts the buyer's own name in, whatever the LLM wrote", () => {
    expect(parseCoach(answer("Namaste Rahul ji, Aapne 3 BHK socha hai."), "3 BHK", "Kavita Joshi")?.opener).toBe("Namaste Kavita ji, Demo Heights se call kiya hai. Aapne 3 BHK socha hai.");
    expect(parseCoach(answer("Aapne 3 BHK socha hai."), "3 BHK", null)?.opener).toBe("Namaste, Demo Heights se call kiya hai. Aapne 3 BHK socha hai.");
  });
  it("drops any other line with a made-up name, keeps ordinary 'ji'", () => {
    const c = parseCoach(answer("Aapne 3 BHK socha hai.", { wants: ["Rahul ji ko garden chahiye", "Haan ji, garden"], ask: ["Suresh ji aayenge?"] }), "3 BHK", "Kavita");
    expect(c?.wants).toEqual(["Haan ji, garden"]);
    expect(c?.ask).toEqual([]);
  });
});
