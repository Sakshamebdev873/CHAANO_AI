import { romanizeHindi } from "./hindi";
import { formatInr } from "./repBrief";

/**
 * Loan Mitra: from the buyer's monthly income, EMIs they already pay and savings, a rough home-loan estimate
 * and the down-payment gap (41% of first-time buyers can't fund the down payment). Bank rules of thumb:
 * EMIs up to half the income (FOIR 0.5), loan up to 80% of the price (LTV), 8.5% for 20 years.
 * An estimate for the chat, never an approval.
 */

const UNIT: Record<string, number> = { cr: 1e7, crore: 1e7, lakh: 1e5, lac: 1e5, l: 1e5, k: 1e3, thousand: 1e3, hazaar: 1e3, hazar: 1e3, hajar: 1e3 };
const AMOUNT = /(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand|hazaa?r|hajaa?r)?(?![a-z\d.])/g;

/** Lower-case Roman text without ₹ and commas; "18 LPA" spelled out. Devanagari ("डेढ़ लाख") reads too. */
const normal = (raw: string) =>
  romanizeHindi(raw.slice(0, 200))
    .replace(/₹|\brs\.?(?=\s|\d|$)|\binr\b/g, "")
    .replace(/,/g, "")
    .replace(/(\d)\s*l\.?\s?p\.?\s?a\b\.?/g, "$1 lakh per annum");

/**
 * The amount in a short answer. The first one with a unit wins ("2 loan, 15k" → 15k), and the unit on a range
 * covers it ("1.5-2 lakh" → 2 lakh). "1 lakh 20 hazar" is one amount. No unit anywhere: the last bare number.
 */
function amountOf(text: string): { n: number; inr?: number } | undefined {
  const nums = [...text.matchAll(AMOUNT)];
  if (nums.length === 0) return undefined;
  const unitOf = (m: RegExpMatchArray) => (m[2] ? (UNIT[m[2]] ?? UNIT[m[2].replace(/s$/, "")]) : undefined);
  const at = nums.findIndex((m) => unitOf(m));
  if (at < 0) return { n: Number(nums.at(-1)![1]) };
  const first = nums[at]!;
  let inr = Number(first[1]) * unitOf(first)!;
  const next = nums[at + 1];
  if (next && unitOf(next) && unitOf(next)! < unitOf(first)! && !text.slice(first.index + first[0].length, next.index).trim()) inr += Number(next[1]) * unitOf(next)!;
  return { n: Number(first[1]), inr };
}

const PER_MONTH = /\b(month|monthly|mahin\w*|mahee\w*|p\.?m|in ?hand)\b/;
const PER_YEAR = /\b(per annum|annum|annual(ly)?|year(ly)?|saal|salana|saalana|ctc|package)\b/;
/** No buyer in this price band takes home this much a month: "15 lakh" is the yearly package. */
const YEARLY_FROM_INR = 5e5;

/**
 * A monthly amount: "90" or "90k" → 90,000 (a bare number under 1,000 means thousands), "1.2 lakh" → 1,20,000.
 * Yearly pay is divided by 12: "18 LPA", "package 24 lakh", and any amount too big to be monthly.
 */
export function parseMonthlyInr(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const text = normal(raw);
  const a = amountOf(text);
  if (!a) return undefined;
  const yearly = PER_YEAR.test(text) && !PER_MONTH.test(text);
  let v = a.inr ?? (a.n < 1000 ? a.n * (yearly ? 1e5 : 1000) : a.n);
  if (yearly || (v >= YEARLY_FROM_INR && !PER_MONTH.test(text))) v /= 12;
  return v > 0 && v <= 1e8 ? Math.round(v) : undefined;
}

/** "nahi", "koi EMI nahi", "no", "0": none. Not "nahi, 15k hai". */
const isNone = (raw: string) => {
  const t = romanizeHindi(raw).trim();
  return /^(no|none|nil|nahi|nahin|zero|0)\b/.test(t) ? !/[1-9]/.test(t) : /^(koi|kuch|abhi)\b.*\b(nahi|nahin)\b/.test(t) && !/[1-9]/.test(t);
};

/** "0", "zero", "0 salary": no income at all. "nahi bataunga" is a refusal to say, not a zero. */
export function noIncome(raw: string | null | undefined): boolean {
  return Boolean(raw) && /^(?:0|zero)(?![\d.])/.test(normal(raw!).trim()) && !/[1-9]/.test(raw!);
}

/** EMIs already paid per month: "nahi" / "koi nahi" / "no" = 0, else like parseMonthlyInr. */
export function parseEmiInr(raw: string | null | undefined): number | undefined {
  if (raw && isNone(raw)) return 0;
  return parseMonthlyInr(raw);
}

/** Savings for the down payment: "15 lakh" → 15,00,000; a bare number under 1,000 means lakhs ("15" → 15 lakh). */
export function parseSavingsInr(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  if (isNone(raw)) return 0;
  const a = amountOf(normal(raw));
  if (!a) return undefined;
  const v = a.inr ?? (a.n < 1000 ? a.n * 1e5 : a.n);
  return v > 0 && v <= 1e9 ? Math.round(v) : undefined;
}

export interface LoanInput {
  priceInr: number;
  monthlyIncome: number;
  existingEmi?: number;
  savingsInr?: number;
  ratePct?: number;
  years?: number;
  foir?: number;
  ltv?: number;
}

export interface LoanCheck {
  maxLoanInr: number;
  loanInr: number;
  emiInr: number;
  downPaymentInr: number;
  gapInr: number;
  fits: "yes" | "stretch" | "no";
  /** The buyer said they earn nothing themselves. */
  noIncome: boolean;
  /** Savings were given (else the gap is the whole down payment and the text says so). */
  savingsKnown: boolean;
}

const round1k = (n: number) => Math.round(n / 1000) * 1000;

export function loanCheck(i: LoanInput): LoanCheck {
  const rate = (i.ratePct ?? 8.5) / 12 / 100;
  const months = (i.years ?? 20) * 12;
  const annuity = (1 - (1 + rate) ** -months) / rate; // ₹ of loan per ₹1 of monthly EMI
  const maxEmi = Math.max(0, i.monthlyIncome * (i.foir ?? 0.5) - (i.existingEmi ?? 0));
  const maxLoan = maxEmi * annuity;
  const loan = Math.min(i.priceInr * (i.ltv ?? 0.8), maxLoan);
  const emi = loan / annuity;
  const down = i.priceInr - loan;
  const gap = Math.max(0, down - (i.savingsInr ?? 0));
  const gapR = round1k(gap);
  const fits = gapR === 0 ? "yes" : gap <= 0.1 * i.priceInr ? "stretch" : "no";
  return {
    maxLoanInr: round1k(maxLoan),
    loanInr: round1k(loan),
    emiInr: round1k(emi),
    downPaymentInr: round1k(down),
    gapInr: gapR,
    fits,
    noIncome: i.monthlyIncome <= 0,
    savingsKnown: i.savingsInr !== undefined,
  };
}

/** What Riya says, word for word, one line (Hinglish). */
export function loanCheckText(c: LoanCheck): string {
  if (c.noIncome) return "Estimate: apni income ke bina home loan mushkil hai. Co-applicant (jaise spouse ya parents) ki monthly income bata dijiye, toh unke saath ka andaza bata doon. Ye sirf andaza hai, bank approval nahi.";
  // EMIs already take half the income: a "₹0 loan" line reads like a bug, so say what it means.
  if (c.loanInr <= 0) return "Estimate: abhi chal rahi EMI ke saath naya home loan mushkil lag raha hai. Ye sirf estimate hai, bank approval nahi. Hamare expert aapko options bata denge.";
  const head = `Estimate: loan ~${formatInr(c.loanInr)}, EMI ~${formatInr(c.emiInr)}/mahina. Down payment ${formatInr(c.downPaymentInr)}`;
  const tail = !c.savingsKnown
    ? "; savings bataiye toh gap bhi bata doon."
    : c.gapInr > 0
      ? `; aapki savings ke baad ${formatInr(c.gapInr)} aur chahiye.`
      : "; aapki savings kaafi hain.";
  return `${head}${tail} Ye sirf estimate hai, bank approval nahi.`;
}
