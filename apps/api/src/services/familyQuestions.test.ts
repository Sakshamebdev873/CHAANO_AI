// Family ke sawaal: which fact answers which question, and what must always go to the rep. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let fq: typeof import("./familyQuestions.js");
let page: typeof import("./familyPage.js");
beforeAll(async () => {
  fq = await import("./familyQuestions.js");
  page = await import("./familyPage.js");
});

describe("matchFact (no LLM)", () => {
  it.each([
    ["school paas mein hai kya?", "school"],
    ["Home loan milega?", "loan"],
    ["possession kab hai", "possession"],
    ["parking milegi?", "parking"],
    ["RERA number kya hai", "rera"],
    ["airport kitna door hai", "commute"],
  ])("%s → %s", (q, id) => expect(fq.matchFact(q)).toBe(id));

  it.each([
    "price mein discount milega?",
    "rate thoda kam karoge?",
    "builder ka pehle ka project kaisa hai",
    "possession late hua toh refund milega?",
    "school ki fees kitni hai",
    "main gate east facing hai kya",
    "kutta paal sakte hain?",
    "loan aur parking dono ka batao",
  ])("goes to the rep: %s", (q) => expect(fq.matchFact(q)).toBeNull());
});

describe("parsePick (the LLM only picks ids)", () => {
  it("keeps known ids, at most two, and drops anything it made up", () => {
    expect(fq.parsePick('{"facts":["school","free_gold","loan","parking"]}')).toEqual(["school", "loan"]);
    expect(fq.parsePick('{"facts":[]}')).toEqual([]);
  });
  it.each(["not json", "null", "[]", '{"facts":"school"}', '{"answer":"50% discount"}'])("unusable: %s", (raw) => expect(fq.parsePick(raw)).toBeNull());
});

describe("the facts", () => {
  it("never promise a discount, and ids are unique", () => {
    expect(new Set(fq.FACTS.map((f) => f.id)).size).toBe(fq.FACTS.length);
    for (const f of fq.FACTS) expect(f.answer).not.toMatch(/discount|guarantee|free gift/i);
  });
  it("the builder button has no fact, so the page says the team will confirm", () => {
    expect(fq.FACTS.some((f) => f.id === "builder")).toBe(false);
    expect(fq.QUICK_QUESTIONS.some((q) => q.topic === "builder")).toBe(true);
  });
});

describe("the page", () => {
  const view = { state: "choose" as const, firstName: "Priya", slots: ["Sat 19 Dec, 11am", "Sun 20 Dec, 11am"] as [string, string] };
  it("shows the answers, escapes the question, and says who will hear back", () => {
    const html = page.renderFamilyPage("t.s", view, [{ question: "<script>x</script>", answer: null }, { question: "School?", answer: "Haan" }]);
    expect(html).toContain("&lt;script&gt;x");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("confirm karke Priya ji ko batayegi");
    expect(html).toContain("Haan");
  });
  it("reads well without a name, and shows the limit notice", () => {
    const html = page.renderFamilyPage("t.s", { ...view, firstName: null }, [{ question: "Q", answer: null }], "limit");
    expect(html).toContain("jisne link bheja unhe batayegi");
    expect(html).toContain("itne sawaal kaafi");
  });
  it("a closed lead takes no questions", () => {
    expect(page.renderFamilyPage("t.s", { state: "closed" })).not.toContain("/ask");
  });
});
