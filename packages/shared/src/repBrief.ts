import { parseBudgetInr } from "./kipps";

/** ₹ amounts the way a rep reads them: ₹85L, ₹1.2Cr, ₹54k. */
export function formatInr(n: number): string {
  const round1 = (x: number) => String(Math.round(x * 10) / 10);
  if (n >= 1e7) return `₹${Math.round(n / 1e5) / 100}Cr`; // ₹1.18Cr, ₹1.2Cr
  if (n >= 1e5) return `₹${round1(n / 1e5)}L`;
  if (n >= 1e3) return `₹${Math.round(n / 1e3)}k`;
  return `₹${Math.round(n)}`;
}

export interface BriefLead {
  budget?: string | null;
  bhk?: string | null;
  location?: string | null;
  timelineMonths?: number | null;
  decisionMaker?: string | null;
  loanStatus?: string | null;
  affordability?: string | null;
  downPaymentGapInr?: number | null;
  objection?: string | null;
  visitFeedback?: string | null;
}

const FEEDBACK_TEXT: Record<string, string> = { good: "bahut achhi", ok: "theek thi", bad: "pasand nahi aayi" };
const MAX = 600;

/** One line, no newlines (Meta refuses them in a template variable). */
const clean = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** "3", "3BHK" and "3 BHK" are all saved by the agents: always shown as "3 BHK". */
export function bhkLabel(bhk: string): string {
  return /bhk/i.test(bhk) ? bhk.replace(/\s*bhk/i, " BHK").trim() : `${bhk.trim()} BHK`;
}

/**
 * The 30-second brief on the rep's card: what the buyer told Riya, so the rep does not call blind. Built from
 * the saved fields only (no LLM), in a fixed order, each part only when known, joined with " · ".
 */
export function repBrief(lead: BriefLead, openQuestion?: string): string {
  const parts: string[] = [];
  if (lead.budget) {
    const inr = parseBudgetInr(lead.budget);
    parts.push(`Budget ${inr ? formatInr(inr) : clean(lead.budget, 30)}`);
  }
  if (lead.bhk) parts.push(clean(bhkLabel(lead.bhk), 20));
  if (lead.location) parts.push(clean(lead.location, 40));
  if (lead.timelineMonths != null) parts.push(lead.timelineMonths === 0 ? "buying now" : `buying in ${lead.timelineMonths} month${lead.timelineMonths === 1 ? "" : "s"}`);
  if (lead.decisionMaker) parts.push(`decides: ${clean(lead.decisionMaker, 40)}`);
  if (lead.downPaymentGapInr && lead.downPaymentGapInr > 0) parts.push(`down payment short ${formatInr(lead.downPaymentGapInr)}`);
  else if (lead.affordability === "yes") parts.push("loan check: fits");
  else if (lead.loanStatus) parts.push(`loan: ${clean(lead.loanStatus, 40)}`);
  if (lead.visitFeedback) parts.push(`visit: ${FEEDBACK_TEXT[lead.visitFeedback] ?? lead.visitFeedback}`);
  if (lead.objection) parts.push(`objection: ${clean(lead.objection, 120)}`);
  if (openQuestion?.trim()) parts.push(`Asked: ${clean(openQuestion, 120)}`);
  return clean(parts.join(" · "), MAX);
}
