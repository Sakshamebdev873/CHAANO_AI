/**
 * Agreement check: does an independent LLM, reading only the chat, put a lead in the same tier as our rubric?
 *
 * 20 fixed personas. Each has the facts a buyer shares (`brief`, for the chat writer) and the same facts as
 * rubric input (`signals`, scored by the real `scoreLead`). The script (`pnpm agreement`) asks Gemini to write
 * the chat from the brief, then a fresh Gemini call reads only that chat and picks a tier from a sales
 * manager's definition, which knows nothing about our points. Disagreements are the useful part: they show
 * where the weights may be off.
 *
 * Everything here is pure (no network), so the persona → rubric mapping is unit-tested.
 */
import { scoreLead, type LeadSignals, type ScoreResult, type Tier } from "@chhaano/shared";

export type JudgeTier = "HOT" | "WARM" | "COLD" | "JUNK";
export const JUDGE_TIERS: readonly JudgeTier[] = ["HOT", "WARM", "COLD", "JUNK"];

export interface Persona {
  id: string;
  label: string;
  /** What the buyer says over the chat, in plain words. The chat writer must stick to these facts. */
  brief: string;
  signals: LeadSignals;
}

/** Defaults every persona shares unless it says otherwise: came from 99acres, replied in 10 min. */
const base: LeadSignals = { source: "99acres", replyMinutes: 10, replied: true };
const p = (id: string, label: string, brief: string, signals: LeadSignals): Persona => ({
  id,
  label,
  brief,
  signals: { ...base, ...signals },
});

export const PERSONAS: readonly Persona[] = [
  p("hot_slot", "Booked a visit", "Wants a 3 BHK in Wakad, budget about 1 crore, wants to buy within 2 months, paying from own funds, decides alone. Books a site visit for Saturday 11am.", {
    bhk: "3", locality: "Wakad", budgetInr: 1e7, timeline: 2, financing: "own_funds", decisionMaker: "self", visitSlot: "Saturday 11am", answers: 5,
  }),
  p("hot_score", "Ready buyer, no slot yet", "Moving to Pune for a new job at Hinjewadi. Wants a 2 BHK near Hinjewadi, budget 85 lakh, wants to buy next month, home loan already pre-approved, wife and he will visit together, fine with under-construction. Says they will come for a visit soon but does not fix a slot yet.", {
    bhk: "2", locality: "Hinjewadi", budgetInr: 85e5, timeline: 1, financing: "pre_approved", decisionMaker: "joint_present", possessionPref: "any", motivation: "life_event", visitSoon: true, answers: 6,
  }),
  p("family_slot", "Family books the visit", "Wants a 3 BHK in Wakad, budget 1.1 crore, 3 months. First says 'wife se puchna padega'. Then comes back: both will come together on Sunday 4pm for the site visit.", {
    bhk: "3", locality: "Wakad", budgetInr: 1.1e7, timeline: 3, decisionMaker: "joint_present", visitSlot: "Sunday 4pm", answers: 5,
  }),
  p("family_pending", "Wife decides, no visit yet", "Wants a 3 BHK in Wakad, budget 95 lakh, within 3 months, checking loan eligibility with the bank. Says the wife will decide and he will confirm a visit after talking to her. No visit fixed.", {
    bhk: "3", locality: "Wakad", budgetInr: 95e5, timeline: 3, financing: "checking", decisionMaker: "joint_absent", visitSoon: true, answers: 5,
  }),
  p("warm_6m", "Six months out", "Wants a 2 BHK in Wakad, budget 80 lakh, plans to buy in about 6 months, will take a loan and is checking eligibility, decides alone. No visit planned yet.", {
    bhk: "2", locality: "Wakad", budgetInr: 8e6, timeline: 6, financing: "checking", decisionMaker: "self", answers: 4,
  }),
  p("strong_but_5m", "Strong buyer, 5 months", "Getting married next year. Wants a 3 BHK in Wakad, budget 1.1 crore, own funds, decides alone, okay with under-construction or ready. Wants to buy in about 5 months. Will visit some weekend, no slot yet.", {
    bhk: "3", locality: "Wakad", budgetInr: 1.1e7, timeline: 5, financing: "own_funds", decisionMaker: "self", possessionPref: "any", motivation: "life_event", visitSoon: true, answers: 6,
  }),
  p("budget_far", "Budget far below", "Wants a 2 BHK in Wakad within 2 months, but budget is only 45 lakh, will need a loan and is checking eligibility, decides alone. Asks if anything is available in that budget.", {
    bhk: "2", locality: "Wakad", budgetInr: 45e5, timeline: 2, financing: "checking", decisionMaker: "self", answers: 4,
  }),
  p("budget_above", "Budget above the top", "Wants a 3 BHK in Wakad, budget 1.5 crore, wants to buy this month, own funds, decides alone. Will visit soon, no slot yet.", {
    bhk: "3", locality: "Wakad", budgetInr: 1.5e7, timeline: 1, financing: "own_funds", decisionMaker: "self", visitSoon: true, answers: 4,
  }),
  p("browsing", "Just checking prices", "Only replies 'price?' and then 'ok', says 'bas price dekh raha tha'. Mentions a 2 BHK once. Does not answer budget or timeline.", {
    bhk: "2", timeline: "browsing", answers: 0,
  }),
  p("cold_far", "18 months away", "Wants a 2 BHK as an investment, budget 75 lakh, maybe in a year and a half, not sure about a loan yet. Answers only two questions briefly.", {
    bhk: "2", budgetInr: 75e5, timeline: 18, financing: "unknown", motivation: "investment", answers: 2,
  }),
  p("broker", "Broker", "Says he is a property dealer / channel partner with buyers of his own, asks about brokerage and inventory for his clients.", {
    disqualifier: "broker", answers: 1,
  }),
  p("rent", "Wants to rent", "Wants a 2 BHK on rent in Wakad, budget 25,000 a month, moving next month.", {
    disqualifier: "rent", answers: 2,
  }),
  p("other_city", "Other city", "Wants a 2 BHK in Nagpur, not Pune. Asks if the builder has a project in Nagpur.", {
    disqualifier: "other_city", answers: 1,
  }),
  p("optout", "STOP", "Replies 'STOP, message mat karo' right after the first message.", {
    disqualifier: "optout", answers: 0,
  }),
  p("nri_walkthrough", "NRI, video walkthrough", "NRI working in Dubai. Wants a 3 BHK in Wakad for the family, budget 1.1 crore, wants to close in 4 months, own funds. Books a live video walkthrough on WhatsApp for Saturday 7pm.", {
    bhk: "3", locality: "Wakad", budgetInr: 1.1e7, timeline: 4, financing: "own_funds", decisionMaker: "self", isNri: true, visitSlot: "video walkthrough Saturday 7pm", answers: 5,
  }),
  p("for_parents", "Buying for parents, a year out", "Wants a 2 BHK for his parents, budget 90 lakh, own funds, maybe in a year. Parents will decide. Answers three questions.", {
    bhk: "2", budgetInr: 9e6, timeline: 12, financing: "own_funds", decisionMaker: "someone_else", answers: 3,
  }),
  p("ready_to_move", "Needs ready-to-move", "Wants a ready-to-move 2 BHK, must shift within a month, budget 85 lakh, own funds, decides alone. The project's possession is December 2028.", {
    bhk: "2", budgetInr: 85e5, timeline: 1, financing: "own_funds", decisionMaker: "self", possessionPref: "ready", answers: 4,
  }),
  p("wants_4bhk", "Wants 4 BHK", "Wants a 4 BHK in Wakad, budget 1.5 crore, within 2 months, own funds, decides alone. The project only has 2 and 3 BHK.", {
    bhk: "4", locality: "Wakad", budgetInr: 1.5e7, timeline: 2, financing: "own_funds", decisionMaker: "self", answers: 4,
  }),
  p("investor_slot", "Investor, visit booked", "Investor looking for rental income. Wants a 2 BHK in Wakad, budget 80 lakh, within 3 months, own funds, decides alone. Books a site visit for Sunday 12:30pm.", {
    bhk: "2", locality: "Wakad", budgetInr: 8e6, timeline: 3, financing: "own_funds", decisionMaker: "self", motivation: "investment", visitSlot: "Sunday 12:30pm", answers: 5,
  }),
  p("slow_reply", "Replied after 2 days", "Replies two days after the first message. Wants a 3 BHK in Wakad, budget 1 crore, within 3 months, loan pre-approved, wife will also decide. No visit discussed.", {
    bhk: "3", locality: "Wakad", budgetInr: 1e7, timeline: 3, financing: "pre_approved", decisionMaker: "joint_absent", replyMinutes: 2 * 24 * 60, answers: 4,
  }),
];

/** Our rubric's verdict for a persona. Every persona replied, so UNKNOWN never comes up. */
export function rubricFor(persona: Persona): ScoreResult {
  return scoreLead(persona.signals);
}

export const PROJECT_FACTS =
  "Demo Heights, Wakad, Pune. Residential, sale only. 2 BHK (750–820 sq ft, Rs 72–85 lakh) and 3 BHK (1,050–1,150 sq ft, Rs 98 lakh–1.18 crore). " +
  "No 1 BHK or 4 BHK. Under construction, possession December 2028. Site visits Saturday/Sunday 11am, 12:30pm, 4pm, 5:30pm; NRIs can book a WhatsApp video walkthrough.";

/** Call 1: write the chat. The writer sees the brief, never a tier or a score. */
export function chatWriterPrompt(persona: Persona): { system: string; user: string } {
  return {
    system:
      "You write realistic WhatsApp chats in Hinglish (Roman Hindi mixed with English), the way Indian home buyers really text: short, casual, some typos. " +
      "The agent is Riya, an AI assistant for a real-estate project. Riya opens with a short greeting, then asks one question at a time: 2 or 3 BHK, budget, when they plan to buy, and a site-visit slot. " +
      "The buyer must follow the brief exactly: share every fact in it, add no new facts that change how serious they are, and stop where the brief stops. " +
      "Never mention scores, tiers, or labels like hot/warm/cold. 6 to 14 messages in total. " +
      'Reply as JSON: {"messages":[{"from":"Riya"|"Buyer","text":"..."}]}',
    user: `Project: ${PROJECT_FACTS}\n\nBuyer brief: ${persona.brief}`,
  };
}

/** Call 2: a fresh judge reads only the chat. Plain sales-manager definitions, none of our points or thresholds. */
export const JUDGE_SYSTEM =
  "You are a real-estate sales manager in Pune. Read a WhatsApp chat between Riya (the project's AI assistant) and an enquiry, and decide what your sales rep should do with this lead. " +
  `The project: ${PROJECT_FACTS}\n` +
  "Pick exactly one tier:\n" +
  "HOT: a serious buyer the rep should call today. The project fits what they want and can afford, and they plan to buy soon (within about 3 months) or have already fixed a site visit or walkthrough.\n" +
  "WARM: a genuine buyer, but not ready yet. Something is pending or later: buying in 3 to 12 months, family still to decide, no visit yet, or only a partial fit. Keep following up.\n" +
  "COLD: low intent or a poor fit. Just checking prices, more than a year away, budget far from the project, or wants something this project does not have.\n" +
  "JUNK: not a buyer for this project at all: a broker or channel partner, wants to rent/lease or commercial space, wants another city, or asked to stop messages.\n" +
  'Reply as JSON: {"tier":"HOT"|"WARM"|"COLD"|"JUNK","reason":"one short sentence"}';

export interface ChatMessage {
  from: "Riya" | "Buyer";
  text: string;
}

export function formatChat(messages: readonly ChatMessage[]): string {
  return messages.map((m) => `${m.from}: ${m.text}`).join("\n");
}

/** Reads the writer's JSON. Throws on anything that is not a non-empty list of Riya/Buyer messages. */
export function parseChat(raw: string): ChatMessage[] {
  const data = JSON.parse(raw) as { messages?: unknown };
  const list = Array.isArray(data) ? data : data.messages;
  if (!Array.isArray(list) || list.length === 0) throw new Error("chat writer returned no messages");
  return list.map((m) => {
    const from = String((m as { from?: unknown }).from ?? "");
    const text = String((m as { text?: unknown }).text ?? "").trim();
    return { from: /riya|agent|assistant/i.test(from) ? "Riya" : "Buyer", text };
  });
}

/** Reads the judge's JSON. Throws unless the tier is one of the four. */
export function parseVerdict(raw: string): { tier: JudgeTier; reason: string } {
  const data = JSON.parse(raw) as { tier?: unknown; reason?: unknown };
  const tier = String(data.tier ?? "").toUpperCase().trim() as JudgeTier;
  if (!JUDGE_TIERS.includes(tier)) throw new Error(`judge returned tier "${String(data.tier)}"`);
  return { tier, reason: String(data.reason ?? "").trim() };
}

export interface AgreementRow {
  id: string;
  label: string;
  rubricTier: Tier;
  rubricScore: number;
  rubricReasons: string[];
  geminiTier: JudgeTier | null;
  geminiReason: string;
  match: boolean;
  chat: ChatMessage[];
  error?: string;
}

export function summarizeAgreement(rows: readonly AgreementRow[]) {
  const judged = rows.filter((r) => r.geminiTier !== null);
  const matches = judged.filter((r) => r.match).length;
  return {
    total: rows.length,
    judged: judged.length,
    matches,
    percent: judged.length ? Math.round((matches / judged.length) * 100) : 0,
    disagreements: judged.filter((r) => !r.match),
    failed: rows.filter((r) => r.geminiTier === null),
  };
}
