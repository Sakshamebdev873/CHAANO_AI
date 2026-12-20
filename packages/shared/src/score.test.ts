import { describe, expect, it } from "vitest";
import {
  DEMO_PROJECT,
  budgetFit,
  detectDisqualifier,
  parseCarpet,
  parseDecisionMaker,
  parseFinancing,
  parseTimeline,
  qualificationPayloadSchema,
  scoreLead,
  signalsFromQualification,
  tierFor,
  whyHot,
} from "./index";

/** Run an agent save through the same path the webhook uses. */
const qualify = (body: Record<string, unknown>, lead: Parameters<typeof signalsFromQualification>[1] = { source: "99acres", enquiryCount: 1 }) =>
  scoreLead(signalsFromQualification(qualificationPayloadSchema.parse({ phone: "+919812345678", ...body }), lead));

describe("scoreLead: weights", () => {
  it("max is 100 and every signal stays within its max", () => {
    const r = scoreLead({
      timeline: 1,
      budgetInr: 95e5,
      visitSlot: "Sat 11am",
      financing: "own_funds",
      decisionMaker: "self",
      bhk: "3",
      carpetSqft: 1100,
      locality: "Wakad",
      possessionPref: "any",
      replyMinutes: 5,
      answers: 6,
      source: "referral",
      enquiryCount: 3,
      motivation: "life_event",
      rentsNearby: true,
    });
    expect(r.score).toBe(100);
    for (const s of r.signals) expect(s.points).toBeLessThanOrEqual(s.max);
    expect(r.signals.reduce((n, s) => n + s.max, 0)).toBe(100);
  });

  it("an empty lead scores only its source", () => {
    expect(scoreLead({}).score).toBe(2);
  });
});

describe("tierFor: the Router chain", () => {
  it("junk wins over everything", () => {
    expect(tierFor({ score: 95, budgetFit: "in_band", timeline: 1, visitSlot: "Sat", disqualifier: "broker" }).tier).toBe("JUNK");
  });
  it("no reply is UNKNOWN", () => {
    expect(tierFor({ score: 0, budgetFit: "unknown", replied: false }).tier).toBe("UNKNOWN");
  });
  it("a booked visit is HOT even with a modest score", () => {
    expect(tierFor({ score: 50, budgetFit: "near", visitSlot: "Sun 4pm" }).tier).toBe("HOT");
  });
  it("76+ with timeline ≤ 3 and budget in band is HOT", () => {
    expect(tierFor({ score: 76, budgetFit: "in_band", timeline: 3 }).tier).toBe("HOT");
  });
  it("76+ but a 6-month timeline is WARM, and says why", () => {
    const r = tierFor({ score: 80, budgetFit: "in_band", timeline: 6 });
    expect(r.tier).toBe("WARM");
    expect(r.reasons).toContain("timeline over 3 months");
  });
  it("76+ but budget only near the band is WARM", () => {
    expect(tierFor({ score: 80, budgetFit: "near", timeline: 2 }).tier).toBe("WARM");
  });

  it("Loan Mitra: a down-payment gap keeps a would-be HOT lead WARM; a booked visit stays HOT", () => {
    expect(tierFor({ score: 80, budgetFit: "in_band", timeline: 2, affordability: "no" })).toEqual({ tier: "WARM", reasons: ["score 80", "down payment gap"] });
    expect(tierFor({ score: 80, budgetFit: "in_band", timeline: 2, affordability: "no", visitSlot: "Sat 11am" }).tier).toBe("HOT");
    expect(tierFor({ score: 80, budgetFit: "in_band", timeline: 2, affordability: "stretch" }).tier).toBe("HOT");
  });
  it("40–75 is WARM, under 40 is COLD", () => {
    expect(tierFor({ score: 40, budgetFit: "unknown" }).tier).toBe("WARM");
    expect(tierFor({ score: 39, budgetFit: "unknown" }).tier).toBe("COLD");
  });
});

describe("personas (Phase 4 exit + edge cases)", () => {
  it("hot: books a visit in chat", () => {
    const r = qualify({
      budget: "90 lakh",
      bhk: "3BHK",
      locality: "Wakad",
      timeline: "2 mahine mein",
      purpose: "shaadi ke baad apna ghar",
      loan_status: "loan pre-approved hai",
      decision_maker: "main aur wife saath aayenge",
      possession: "koi bhi chalega",
      visit_slot: "Sat 21 Dec, 11am",
    });
    expect(r.tier).toBe("HOT");
    expect(r.score).toBeGreaterThanOrEqual(76);
    expect(whyHot(r)).toMatch(/visit booked: Sat 21 Dec, 11am/);
  });

  it("hot without a slot: high score, 0–3 months, budget fits", () => {
    const r = qualify(
      {
        budget: "1 Cr",
        bhk: "2",
        locality: "Baner",
        timeline: "0-3 months",
        loan_status: "own funds",
        decision_maker: "khud",
        possession: "under construction",
        visit_intent: "haan weekend pe",
        answers: 6,
        reply_minutes: 10,
      },
      { source: "referral", enquiryCount: 2 },
    );
    expect(r.score).toBeGreaterThanOrEqual(76);
    expect(r.tier).toBe("HOT");
  });

  it("warm: real buyer, 6 months out", () => {
    const r = qualify({ budget: "85L", bhk: "2", locality: "Hinjewadi", timeline: "6 months", loan_status: "eligibility check chal raha", decision_maker: "self" });
    expect(r.tier).toBe("WARM");
  });

  it("cold: vague, a year out, no budget", () => {
    const r = qualify({ timeline: "next year", decision_maker: "parents decide karenge" }, { source: "meta", enquiryCount: 1 });
    expect(r.tier).toBe("COLD");
  });

  it("broker is JUNK, sent to the CP desk", () => {
    const r = qualify({ notes: "Main broker hoon, mere paas clients hain", budget: "1 Cr", timeline: "1 month" });
    expect(r.tier).toBe("JUNK");
    expect(r.reasons[0]).toMatch(/CP desk/);
  });

  it("rent is JUNK, but someone who pays rent nearby is a buyer", () => {
    expect(qualify({ notes: "2BHK rent pe chahiye" }).tier).toBe("JUNK");
    const buyer = qualify({ purpose: "abhi kiraye pe rehte hain, rent se pareshan", timeline: "3 months", budget: "80L", bhk: "2" });
    expect(buyer.tier).not.toBe("JUNK");
    expect(buyer.signals.find((s) => s.key === "motivation")?.points).toBe(3);
  });

  it("budget refused: budget scores 0, chat goes on", () => {
    const r = qualify({ budget: "nahi bataya", timeline: "2 months", bhk: "3", decision_maker: "self", loan_status: "own funds" });
    expect(r.budgetFit).toBe("unknown");
    expect(r.signals.find((s) => s.key === "budget")?.points).toBe(0);
    expect(r.tier).not.toBe("HOT");
  });

  it("spouse decides: decision-maker scores 5", () => {
    const r = qualify({ decision_maker: "wife bhi decide karegi" });
    expect(r.signals.find((s) => s.key === "decision")?.points).toBe(5);
  });

  it("NRI: a video walkthrough counts as the visit", () => {
    const r = qualify({ nri: "yes", visit_slot: "video walkthrough Sun 9pm IST", timeline: "3 months", budget: "1.1 Cr" });
    expect(r.signals.find((s) => s.key === "visit")?.why).toMatch(/walkthrough booked/);
    expect(r.tier).toBe("HOT");
  });

  it("Devanagari name and notes don't break parsing", () => {
    const r = qualify({ name: "राहुल", notes: "मुझे 2BHK चाहिए", timeline: "3 months", budget: "75 लाख" });
    expect(r.tier).not.toBe("JUNK");
  });

  it("STOP is JUNK (optout)", () => {
    expect(qualify({ notes: "STOP" }).tier).toBe("JUNK");
    expect(detectDisqualifier("please don't message me")).toBe("optout");
  });

  it("replies 5 hours later: engagement drops to 4, but a booked visit is still HOT", () => {
    const late = qualify({ reply_minutes: 300, answers: 4, timeline: "2 mahine", budget: "90 lakh", visit_slot: "Sun 4pm" });
    expect(late.signals.find((s) => s.key === "engagement")).toMatchObject({ points: 4, why: "replied the same day" });
    expect(late.tier).toBe("HOT");
    const nextDay = qualify({ reply_minutes: 26 * 60, answers: 2 });
    expect(nextDay.signals.find((s) => s.key === "engagement")?.points).toBe(1);
  });

  it.each([
    ["मैं ब्रोकर हूँ", "broker"],
    ["मैं एजेंट हूं", "broker"],
    ["दलाल हूँ", "broker"],
    ["ब्रोकर नहीं हूँ, खुद के लिए चाहिए", undefined],
    ["किराए पे चाहिए", "rent"],
    ["अभी किराए पे रहता हूँ, अपना घर लेना है", undefined],
    ["दुकान चाहिए", "commercial"],
    ["मैसेज मत भेजो", "optout"],
  ])("voice STT in Devanagari: disqualifier %j → %s", (text, want) => {
    expect(detectDisqualifier(text)).toBe(want);
  });

  it.each([
    ["लोन प्री-अप्रूव्ड है", "pre_approved"],
    ["लोन मंजूर हो गया है", "pre_approved"],
    ["खुद के पैसे से, लोन नहीं", "own_funds"],
    ["बैंक से बात चल रही है", "checking"],
  ])("voice STT in Devanagari: financing %j → %s", (text, want) => {
    expect(parseFinancing(text)).toBe(want);
  });

  it.each([
    ["मैं खुद डिसाइड करूँगा", "self"],
    ["पत्नी के साथ आएंगे", "joint_present"],
    ["घरवाले फैसला करेंगे", "joint_absent"],
    ["बेटे के लिए ले रहे हैं", "someone_else"],
  ])("voice STT in Devanagari: decision maker %j → %s", (text, want) => {
    expect(parseDecisionMaker(text)).toBe(want);
  });

  it.each([
    ["main hi decide karunga", "self"],
    ["main decide karunga", "self"],
    ["I will decide", "self"],
    ["I'll decide myself", "self"],
    ["wife se puchna padega", "joint_absent"],
    ["main aur wife decide karenge", "joint_absent"],
  ])("judge-style decision maker %j → %s", (text, want) => {
    expect(parseDecisionMaker(text)).toBe(want);
  });

  it.each([
    ["loan approved hai", "pre_approved"],
    ["home loan approved", "pre_approved"],
    ["loan abhi approve nahi hua", "checking"],
    ["home loan lena hai", "checking"],
    ["loan lunga", "checking"],
    ["no loan, full payment", "own_funds"],
  ])("judge-style financing %j → %s", (text, want) => {
    expect(parseFinancing(text)).toBe(want);
  });

  it("a whole Devanagari voice save scores like the Hinglish one", () => {
    const hi = qualify({ budget: "अस्सी लाख", timeline: "दो महीने में", loan_status: "लोन मंजूर हो गया है", decision_maker: "मैं खुद डिसाइड करूँगा", visit_slot: "Sat 11am" });
    const en = qualify({ budget: "80 lakh", timeline: "2 mahine", loan_status: "loan sanction ho gaya", decision_maker: "main khud decide karunga", visit_slot: "Sat 11am" });
    expect(hi.score).toBe(en.score);
    expect(hi.tier).toBe("HOT");
  });

  it("LLM filler values count as missing", () => {
    const q = qualificationPayloadSchema.parse({ phone: "9812345678", budget: "null", bhk: "N/A", timeline: "" });
    expect(q.budget).toBeUndefined();
    expect(q.bhk).toBeUndefined();
    expect(q.timeline).toBeUndefined();
  });
});

describe("parsers", () => {
  it.each([
    ["2 mahine", 2],
    ["0-3 months", 3],
    ["3 se 6 mahine", 6],
    ["1 saal", 12],
    ["next year", 12],
    ["turant", 1],
    ["2 weeks", 1],
    ["bas price dekh raha hoon", "browsing"],
    ["अह, दो महीने में", 2],
    ["तीन से छह महीने", 6],
    ["अभी बस देख रहा हूं", "browsing"],
    ["एक साल", 12],
  ])("timeline %s → %s", (raw, months) => {
    expect(parseTimeline(raw)).toBe(months);
  });

  it("financing", () => {
    expect(parseFinancing("loan sanction ho gaya")).toBe("pre_approved");
    expect(parseFinancing("khud ke paise")).toBe("own_funds");
    expect(parseFinancing("bank se baat chal rahi")).toBe("checking");
    expect(parseFinancing("pata nahi")).toBe("unknown");
  });

  it("decision-maker", () => {
    expect(parseDecisionMaker("bhai ke liye le raha hoon")).toBe("someone_else");
    expect(parseDecisionMaker("hum dono saath aayenge")).toBe("joint_present");
    expect(parseDecisionMaker("parents decide karenge")).toBe("joint_absent");
    expect(parseDecisionMaker("main khud")).toBe("self");
  });

  it("budget fit against the project band", () => {
    expect(budgetFit(95e5)).toBe("in_band");
    expect(budgetFit(62e5)).toBe("near"); // 11% under 70L
    expect(budgetFit(40e5)).toBe("far");
    expect(budgetFit(2e7)).toBe("near");
    expect(budgetFit(undefined)).toBe("unknown");
    expect(DEMO_PROJECT.budgetMinInr).toBe(70e5);
  });
});

describe("review fixes (15 Dec): filler visit slots", () => {
  it.each([false, "no", "No.", "not booked yet", "not yet", "pending", "TBD", "abhi nahi", "nahi"])("visit_slot %j is not a booked visit", (slot) => {
    const q = qualificationPayloadSchema.parse({ phone: "+919812345678", visit_slot: slot });
    expect(q.visit_slot).toBeUndefined();
    expect(qualify({ visit_slot: slot, timeline: "8 months" }).tier).not.toBe("HOT");
  });

  it("a real slot still counts", () => {
    expect(qualificationPayloadSchema.parse({ phone: "+919812345678", visit_slot: "Sat 21 Dec, 11am" }).visit_slot).toBe("Sat 21 Dec, 11am");
  });

  it.each(["not interested", "no, not soon", "nahi, abhi nahi"])("visit_intent %j is not 'will visit'", (intent) => {
    const q = qualificationPayloadSchema.parse({ phone: "+919812345678", visit_intent: intent });
    expect(signalsFromQualification(q).visitSoon).toBe(false);
  });
});

describe("review fixes (15 Dec): disqualifiers", () => {
  it.each([
    "not a broker",
    "no brokers please",
    "broker nahi hoon",
    "currently on rent, want to buy",
    "rent pe rehta hoon, ab khareedna hai",
    "mujhe rent nahi chahiye, buy karna hai",
    "kiraye pe rehte hain, apna flat lena hai",
    "not in pune right now (NRI)",
    "don't contact me on weekends",
  ])("%j is not a disqualifier", (text) => {
    expect(detectDisqualifier(text)).toBeUndefined();
  });

  it.each([
    ["main broker hoon", "broker"],
    ["rent pe chahiye", "rent"],
    ["looking for a rental flat", "rent"],
    ["Bangalore mein chahiye, other city", "other_city"],
  ])("%j is still %s", (text, dq) => {
    expect(detectDisqualifier(text)).toBe(dq);
  });

  it.each(["STOP", "stop.", "Stop please", "please stop messaging", "band karo", "message mat bhejo", "मैसेज मत भेजो", "don't message me"])(
    "%j is an opt-out",
    (text) => {
      expect(detectDisqualifier(text)).toBe("optout");
    },
  );

  // Live test, 20 Dec: "Brochure mat bhejo" opted the buyer out, and "msg mat karo" did not.
  it.each(["pls stop", "msg mat karo", "Mujhe msg mat karo ab", "mujhe message mat bhejna", "messages band kar do", "band kar dijiye", "mat karo message", "mat bhejo", "ab mat bhejo", "remove my number", "स्टॉप", "don’t message me", "message karna band karo", "Don't call me"])(
    "%j is an opt-out too",
    (text) => {
      expect(detectDisqualifier(text)).toBe("optout");
    },
  );
  it.each([
    "Brochure mat bhejo, possession kab hai wo batao",
    "photos mat bhejo abhi, pehle price",
    "Don't call me, WhatsApp pe baat karo",
    "Stop ke paas hai kya project?",
    "AC band karo matlab?",
    "gate raat ko band karo ge kya",
    "call mat karo, message karo",
    "aapne message nahi bheja",
    "office space ke paas ghar chahiye",
    "mera office space se door hai",
    "neeche shop bhi hai kya?",
    "broker ke through nahi lena",
  ])("%j is a normal buyer message", (text) => {
    expect(detectDisqualifier(text)).toBeUndefined();
  });
  it.each(["shop chahiye", "dukaan chahiye", "office space chahiye", "commercial property dekh raha hoon"])("%j is still commercial", (text) => {
    expect(detectDisqualifier(text)).toBe("commercial");
  });

  it("a buyer who rents nearby gets the bonus, not JUNK", () => {
    const r = qualify({ notes: "kiraye pe rehte hain, apna flat lena hai", visit_slot: "Sat 11am" });
    expect(r.tier).toBe("HOT");
    expect(r.signals.find((s) => s.key === "motivation")?.why).toBe("rents nearby");
  });
});

describe("review fixes (15 Dec): parsers", () => {
  it.each([
    ["6 months to 1 year", 12],
    ["within 15 days", 1],
    ["15 din mein", 1],
    ["45 days", 2],
    ["next month", 1],
    ["agle mahine", 1],
  ])("timeline %s → %s", (raw, months) => {
    expect(parseTimeline(raw)).toBe(months);
  });

  it("timeline stays fast on huge input", () => {
    const t0 = Date.now();
    parseTimeline("1".repeat(30_000));
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it("negated financing is not pre-approved", () => {
    expect(parseFinancing("not pre-approved")).not.toBe("pre_approved");
    expect(parseFinancing("loan not sanctioned yet")).not.toBe("pre_approved");
  });

  it("'main khud decide karunga' is self", () => {
    expect(parseDecisionMaker("main khud decide karunga")).toBe("self");
    expect(parseDecisionMaker("wife decide karegi")).toBe("joint_absent");
  });

  it("an unknown source can't poison the score", () => {
    const r = scoreLead({ source: "constructor", replied: true });
    expect(Number.isFinite(r.score)).toBe(true);
  });

  it("10 BHK is not 1 BHK, and a one-letter locality matches nothing", () => {
    const spec = (s: Parameters<typeof scoreLead>[0]) => scoreLead(s).signals.find((x) => x.key === "specificity")!;
    expect(spec({ bhk: "10 BHK" }).why).toContain("10 BHK");
    expect(spec({ locality: "a" }).points).toBe(1);
  });

  it.each([
    ["12000 sqft", 12000],
    ["around 1100 sq ft", 1100],
    ["₹80,00,000 budget, 950 sqft", 950],
  ])("carpet %s → %d", (raw, sqft) => {
    expect(parseCarpet(raw)).toBe(sqft);
  });
});
