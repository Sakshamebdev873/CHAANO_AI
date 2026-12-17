import { formatInr } from "./repBrief";

/**
 * Loan Mitra: from the buyer's monthly income, EMIs they already pay and savings, a rough home-loan estimate
 * and the down-payment gap (41% of first-time buyers can't fund the down payment). Bank rules of thumb:
 * EMIs up to half the income (FOIR 0.5), loan up to 80% of the price (LTV), 8.5% for 20 years.
 * An estimate for the chat, never an approval.
 */

const UNIT: Record<string, number> = { cr: 1e7, crore: 1e7, crores: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, k: 1e3, thousand: 1e3, hazaar: 1e3, hazar: 1e3 };

function amountOf(raw: string | null | undefined): { n: number; unit?: number } | undefined {
  if (!raw) return undefined;
  const text = raw.toLowerCase().replace(/₹|\brs\.?|\binr\b/g, "").replace(/,/g, "");
  const m = /(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|l|k|thousand|hazaa?r)?(?![a-z])/.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  return { n, unit: m[2] ? UNIT[m[2]] ?? UNIT[m[2].replace(/s$/, "")] : undefined };
}

/** A monthly amount: "90" or "90k" → 90,000 (a bare number under 1,000 means thousands), "1.2 lakh" → 1,20,000. */
export function parseMonthlyInr(raw: string | null | undefined): number | undefined {
  const a = amountOf(raw);
  if (!a) return undefined;
  const v = a.unit ? a.n * a.unit : a.n < 1000 ? a.n * 1000 : a.n;
  return v > 0 && v <= 1e8 ? Math.round(v) : undefined;
}

/** EMIs already paid per month: "nahi" / "koi nahi" / "no" = 0, else like parseMonthlyInr. */
export function parseEmiInr(raw: string | null | undefined): number | undefined {
  if (raw && /^\s*(no|none|nil|nahi|nahin|koi nahi|zero|0)\b/i.test(raw)) return 0;
  return parseMonthlyInr(raw);
}

/** Savings for the down payment: "15 lakh" → 15,00,000; a bare number under 1,000 means lakhs ("15" → 15 lakh). */
export function parseSavingsInr(raw: string | null | undefined): number | undefined {
  if (raw && /^\s*(no|none|nil|nahi|nahin|kuch nahi|zero|0)\b/i.test(raw)) return 0;
  const a = amountOf(raw);
  if (!a) return undefined;
  const v = a.unit ? a.n * a.unit : a.n < 1000 ? a.n * 1e5 : a.n;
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
    savingsKnown: i.savingsInr !== undefined,
  };
}

/** What Riya says, word for word, one line (Hinglish). */
export function loanCheckText(c: LoanCheck): string {
  const head = `Estimate: loan ~${formatInr(c.loanInr)}, EMI ~${formatInr(c.emiInr)}/mahina. Down payment ${formatInr(c.downPaymentInr)}`;
  const tail = !c.savingsKnown
    ? "; savings bataiye toh gap bhi bata doon."
    : c.gapInr > 0
      ? `; aapki savings ke baad ${formatInr(c.gapInr)} aur chahiye.`
      : "; aapki savings kaafi hain.";
  return `${head}${tail} Ye sirf estimate hai, bank approval nahi.`;
}
