import { romanizeHindi } from "./hindi";

/**
 * Chhaano's lead-scoring rubric: adapted BANT, 10 signals, 100 points.
 * The weights are our proposal, not a validated model; a pilot calibrates them on closed deals.
 * Express runs it on every save_qualification and writes the tier back to the Kipps contact, so both agree.
 */

export type Tier = "HOT" | "WARM" | "COLD" | "UNKNOWN" | "JUNK";

export const HOT_MIN = 76;
export const WARM_MIN = 40;

/** What the project on sale offers. Budget fit, locality match and possession fit are scored against it. */
export interface ProjectProfile {
  name: string;
  budgetMinInr: number;
  budgetMaxInr: number;
  localities: readonly string[];
  bhks: readonly string[];
  possession: "ready" | "under_construction";
}

/** Placeholder project for the demo. A real broker sets their own. */
export const DEMO_PROJECT: ProjectProfile = {
  name: "Demo Heights",
  budgetMinInr: 70e5,
  budgetMaxInr: 1.2e7,
  localities: ["wakad", "hinjewadi", "baner", "pimple saudagar"],
  bhks: ["2", "3"],
  possession: "under_construction",
};

export type Disqualifier = "broker" | "rent" | "commercial" | "other_city" | "student" | "job_seeker" | "competitor" | "optout";
export type BudgetFit = "in_band" | "near" | "far" | "unknown";
export type Financing = "own_funds" | "pre_approved" | "checking" | "unknown";
export type DecisionMaker = "self" | "joint_present" | "joint_absent" | "someone_else";
export type Motivation = "life_event" | "investment" | "none";
export type PossessionPref = "ready" | "under_construction" | "any";

/** Everything the rubric looks at. Missing values score 0 for their signal. */
export interface LeadSignals {
  /** Months until purchase. "browsing" = just checking prices. */
  timeline?: number | "browsing";
  budgetInr?: number;
  /** Has a specific visit slot (or, for an NRI, a video walkthrough / family visit). */
  visitSlot?: string | null;
  /** Said they will visit, no slot yet. */
  visitSoon?: boolean;
  financing?: Financing;
  decisionMaker?: DecisionMaker;
  bhk?: string;
  carpetSqft?: number;
  locality?: string;
  possessionPref?: PossessionPref;
  /** Minutes from our first message to their first reply. */
  replyMinutes?: number;
  /** Questions they answered in the chat. One-word replies count as 0. */
  answers?: number;
  /** false = never replied (UNKNOWN tier). */
  replied?: boolean;
  source?: string;
  enquiryCount?: number;
  motivation?: Motivation;
  rentsNearby?: boolean;
  isNri?: boolean;
  disqualifier?: Disqualifier;
  /** Loan Mitra: can they fund it? "no" = the down-payment gap is over 10% of the price. */
  affordability?: "yes" | "stretch" | "no";
}

export interface SignalScore {
  key: string;
  label: string;
  points: number;
  max: number;
  why: string;
}

export interface ScoreResult {
  score: number;
  tier: Tier;
  budgetFit: BudgetFit;
  signals: SignalScore[];
  /** Why this tier, in plain words: goes on the rep's card and Kipps' `why_hot`. */
  reasons: string[];
}

const lakhs = (inr: number) => (inr >= 1e7 ? `${+(inr / 1e7).toFixed(2)} Cr` : `${Math.round(inr / 1e5)}L`);

export function budgetFit(budgetInr: number | undefined, project: ProjectProfile = DEMO_PROJECT): BudgetFit {
  if (!budgetInr) return "unknown";
  if (budgetInr >= project.budgetMinInr && budgetInr <= project.budgetMaxInr) return "in_band";
  // Above the band is still a buyer for the top units; below by up to 15% is close.
  if (budgetInr > project.budgetMaxInr) return "near";
  return (project.budgetMinInr - budgetInr) / project.budgetMinInr <= 0.15 ? "near" : "far";
}

const SOURCE_POINTS: Record<string, number> = {
  referral: 5,
  walkin: 5,
  "walk-in": 5,
  ctwa: 5,
  whatsapp: 5,
  google: 4,
  website: 4,
  "99acres": 3,
  magicbricks: 3,
  housing: 3,
  meta: 1,
};

function scoreSignals(s: LeadSignals, project: ProjectProfile): { signals: SignalScore[]; fit: BudgetFit } {
  const out: SignalScore[] = [];
  const add = (key: string, label: string, max: number, points: number, why: string) =>
    out.push({ key, label, max, points: Math.min(points, max), why });

  // 1. Timeline (20)
  const t = s.timeline;
  if (t === "browsing") add("timeline", "Purchase timeline", 20, 0, "just checking prices");
  else if (t === undefined) add("timeline", "Purchase timeline", 20, 0, "not shared");
  else if (t <= 3) add("timeline", "Purchase timeline", 20, 20, t <= 1 ? "buying this month" : `buying in ${t} months`);
  else if (t <= 6) add("timeline", "Purchase timeline", 20, 12, `buying in ${t} months`);
  else if (t <= 12) add("timeline", "Purchase timeline", 20, 5, `buying in ${t} months`);
  else add("timeline", "Purchase timeline", 20, 0, "more than a year away");

  // 2. Budget fit with inventory (15)
  const fit = budgetFit(s.budgetInr, project);
  const band = `${lakhs(project.budgetMinInr)}–${lakhs(project.budgetMaxInr)}`;
  const budgetWhy = !s.budgetInr ? "not shared" : fit === "in_band" ? `${lakhs(s.budgetInr)}, fits` : `${lakhs(s.budgetInr)} vs ${band}`;
  add("budget", "Budget fit", 15, { in_band: 15, near: 8, far: 0, unknown: 0 }[fit], budgetWhy);

  // 3. Site-visit commitment (15). NRI: a video walkthrough or a family visit counts as the slot.
  if (s.visitSlot) add("visit", "Site visit", 15, 15, `${s.isNri ? "walkthrough" : "visit"} booked: ${s.visitSlot}`);
  else if (s.visitSoon) add("visit", "Site visit", 15, 7, "will visit, no slot yet");
  else add("visit", "Site visit", 15, 0, "no visit planned");

  // 4. Financing (10)
  const fin = s.financing;
  if (fin === "own_funds") add("financing", "Financing", 10, 10, "own funds");
  else if (fin === "pre_approved") add("financing", "Financing", 10, 10, "loan pre-approved");
  else if (fin === "checking") add("financing", "Financing", 10, 6, "loan eligibility in progress");
  else if (fin === "unknown") add("financing", "Financing", 10, 2, "not sure yet");
  else add("financing", "Financing", 10, 0, "not asked");

  // 5. Decision-maker (10)
  const dm = s.decisionMaker;
  const dmPoints: Record<DecisionMaker, number> = { self: 10, joint_present: 10, joint_absent: 5, someone_else: 2 };
  const dmWhy: Record<DecisionMaker, string> = {
    self: "decides alone",
    joint_present: "decision-makers will visit together",
    joint_absent: "spouse/family also decides",
    someone_else: "buying for someone else",
  };
  add("decision", "Decision-maker", 10, dm ? dmPoints[dm] : 0, dm ? dmWhy[dm] : "not asked");

  // 6. Requirement specificity (8): a BHK we have +3, carpet area +2, a locality we cover +3 (+1 if elsewhere)
  let spec = 0;
  const specWhy: string[] = [];
  const bhk = s.bhk?.match(/\d+/)?.[0];
  if (bhk && project.bhks.includes(bhk)) {
    spec += 3;
    specWhy.push(`${bhk} BHK`);
  } else if (bhk) {
    spec += 1;
    specWhy.push(`${bhk} BHK (not in this project)`);
  }
  if (s.carpetSqft) {
    spec += 2;
    specWhy.push(`${s.carpetSqft} sq ft`);
  }
  const loc = s.locality?.toLowerCase().trim();
  if (loc && project.localities.some((l) => loc.includes(l) || (loc.length >= 3 && l.includes(loc)))) {
    spec += 3;
    specWhy.push(s.locality as string);
  } else if (loc) {
    spec += 1;
    specWhy.push(`${s.locality} (outside our area)`);
  }
  add("specificity", "Clear requirement", 8, spec, specWhy.join(", ") || "vague");

  // 7. Possession fit (6)
  const pp = s.possessionPref;
  if (pp === "any") add("possession", "Possession fit", 6, 6, "flexible on possession");
  else if (pp === project.possession) add("possession", "Possession fit", 6, 6, "possession matches");
  else if (pp) add("possession", "Possession fit", 6, 0, pp === "ready" ? "wants ready-to-move" : "wants under-construction");
  else add("possession", "Possession fit", 6, 0, "not asked");

  // 8. Engagement (8)
  const answers = s.answers ?? 0;
  if (s.replied === false || (s.replyMinutes === undefined && s.answers === undefined)) add("engagement", "Engagement", 8, 0, "no reply yet");
  else if (answers === 0) add("engagement", "Engagement", 8, 1, "one-word replies");
  else if (s.replyMinutes === undefined) add("engagement", "Engagement", 8, answers >= 3 ? 6 : 4, `answered ${answers} questions`);
  else if (s.replyMinutes <= 60) add("engagement", "Engagement", 8, answers >= 3 ? 8 : 6, "replied within the hour");
  else if (s.replyMinutes <= 24 * 60) add("engagement", "Engagement", 8, 4, "replied the same day");
  else add("engagement", "Engagement", 8, 1, "slow to reply");

  // 9. Source (5) + repeat enquiry (+2, our assumption)
  const src = s.source?.toLowerCase() ?? "";
  const repeat = (s.enquiryCount ?? 1) >= 2;
  const srcPoints = Object.hasOwn(SOURCE_POINTS, src) ? SOURCE_POINTS[src]! : 2; // a plain lookup would find "constructor"
  add("source", "Source", 5, srcPoints + (repeat ? 2 : 0), `${src || "unknown"}${repeat ? `, enquired ${s.enquiryCount} times` : ""}`);

  // 10. Motivation (3). "Rents nearby" is +3 (our modifier).
  const mot = s.motivation === "life_event" ? 3 : s.motivation === "investment" ? 2 : 0;
  const motWhy = s.rentsNearby
    ? "rents nearby"
    : s.motivation === "life_event"
      ? "life event (wedding, job move, family)"
      : s.motivation === "investment"
        ? "investor with a plan"
        : "not shared";
  add("motivation", "Motivation", 3, mot + (s.rentsNearby ? 3 : 0), motWhy);

  return { signals: out, fit };
}

const DQ_TEXT: Record<Disqualifier, string> = {
  broker: "broker / channel partner (send to CP desk)",
  rent: "wants to rent, not buy",
  commercial: "wants commercial, project is residential",
  other_city: "wants another city",
  student: "student",
  job_seeker: "looking for a job",
  competitor: "competitor",
  optout: "asked us to stop (STOP)",
};

/**
 * Hard mismatches: things the project on sale can't offer this buyer, however keen they are.
 * Budget far below the band (more than 15% under the cheapest unit), ready-to-move wanted from an
 * under-construction project, or a BHK the project doesn't have. Found by the Gemini agreement check
 * (16 Dec): the rubric gave these WARM, a sales manager would call them cold for this project.
 */
export function projectMismatch(s: LeadSignals, project: ProjectProfile = DEMO_PROJECT): string[] {
  const out: string[] = [];
  if (budgetFit(s.budgetInr, project) === "far" && s.budgetInr) {
    out.push(`budget ${lakhs(s.budgetInr)}, cheapest unit ${lakhs(project.budgetMinInr)}`);
  }
  if (s.possessionPref === "ready" && project.possession === "under_construction") out.push("wants ready-to-move, project is under construction");
  const bhk = s.bhk?.match(/\d+/)?.[0];
  if (bhk && !project.bhks.includes(bhk)) out.push(`wants ${bhk} BHK, project has ${project.bhks.join("/")} BHK`);
  return out;
}

/**
 * The Router chain, in order: junk → no reply → visit booked → project mismatch (cold) → score ≥ 76
 * with timeline ≤ 3 months and budget in band → ≥ 40 → cold. A 76+ lead that misses the timeline or
 * budget check is WARM. A booked visit stays HOT even with a mismatch: the buyer is flexible, and the
 * rep sees the mismatch on the card.
 */
export function tierFor(input: {
  score: number;
  budgetFit: BudgetFit;
  timeline?: number | "browsing";
  visitSlot?: string | null;
  disqualifier?: Disqualifier;
  replied?: boolean;
  /** From projectMismatch(). */
  mismatch?: string[];
  /** Loan Mitra result. "no" keeps a would-be HOT lead (no visit booked) at WARM. */
  affordability?: "yes" | "stretch" | "no";
}): { tier: Tier; reasons: string[] } {
  if (input.disqualifier) return { tier: "JUNK", reasons: [DQ_TEXT[input.disqualifier]] };
  if (input.replied === false) return { tier: "UNKNOWN", reasons: ["no reply yet: voice call next"] };
  const mismatch = input.mismatch ?? [];
  if (input.visitSlot) {
    return { tier: "HOT", reasons: [`site visit booked: ${input.visitSlot}`, `score ${input.score}`, ...mismatch.map((m) => `check: ${m}`)] };
  }
  if (mismatch.length) return { tier: "COLD", reasons: [`project mismatch: ${mismatch.join("; ")}`, `score ${input.score}`] };

  const soon = typeof input.timeline === "number" && input.timeline <= 3;
  if (input.score >= HOT_MIN && soon && input.budgetFit === "in_band" && input.affordability === "no") {
    return { tier: "WARM", reasons: [`score ${input.score}`, "down payment gap"] };
  }
  if (input.score >= HOT_MIN && soon && input.budgetFit === "in_band") {
    return { tier: "HOT", reasons: [`score ${input.score}`, `buying within ${input.timeline} months`, "budget fits"] };
  }
  if (input.score >= WARM_MIN) {
    const missed = input.score >= HOT_MIN ? [!soon ? "timeline over 3 months" : "budget outside the band"] : [];
    return { tier: "WARM", reasons: [`score ${input.score}`, ...missed] };
  }
  return { tier: "COLD", reasons: [`score ${input.score} (under ${WARM_MIN})`] };
}

/** Score a lead and decide its tier with the same rules as the Kipps Router. */
export function scoreLead(s: LeadSignals, project: ProjectProfile = DEMO_PROJECT): ScoreResult {
  const { signals, fit } = scoreSignals(s, project);
  const score = signals.reduce((n, x) => n + x.points, 0);
  const { tier, reasons } = tierFor({ ...s, score, budgetFit: fit, mismatch: projectMismatch(s, project) });
  return { score, tier, budgetFit: fit, signals, reasons };
}

/** One line for the rep's card and Kipps' `why_hot`, e.g. "Score 88 · visit booked: Sat 11am · buying in 2 months · 95L, fits". */
export function whyHot(result: ScoreResult): string {
  const parts = ["visit", "timeline", "budget", "financing", "decision"]
    .map((key) => result.signals.find((s) => s.key === key))
    .filter((s): s is SignalScore => Boolean(s && s.points > 0))
    .map((s) => s.why);
  return [`Score ${result.score}`, ...parts].join(" · ").slice(0, 250);
}

// ---------------------------------------------------------------------------------------------
// Reading signals out of what the WhatsApp agent saves. The agent writes short Hinglish phrases
// ("2 mahine mein", "wife bhi decide karegi", "loan ka pata nahi"), so these read words, not enums.
// ---------------------------------------------------------------------------------------------

const lower = (raw: string | null | undefined) => (raw ?? "").toLowerCase().trim();
/** Lower-cased, with the Devanagari words the parsers know turned into Roman (voice STT writes Hindi in Devanagari). */
const roman = (raw: string | null | undefined) => romanizeHindi(lower(raw).slice(0, 500));

export function parseTimeline(raw: string | number | null | undefined): number | "browsing" | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (typeof raw === "number") return raw;
  const text = romanizeHindi(lower(raw).slice(0, 300)); // the range regex backtracks on long digit runs
  if (/brows|just (looking|checking)|price (dekh|check)|sirf dekh|bas dekh|abhi nahi|not (now|sure)|no plan/.test(text)) return "browsing";
  if (/immediate|turant|asap|right away|this month|is mahine|next month|agle mahine|ready to buy/.test(text)) return 1;
  const units = "(day|din\\b|week|hafte|hafta|month|mahin|mahee|mnth|year|saal|sal\\b|yr)";
  // "6 months to 1 year": each side may carry its own unit; the upper end's unit wins.
  const range = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${units}[a-z]*)?\\s*(?:-|–|to|se)\\s*(\\d+(?:\\.\\d+)?)\\s*${units}?`));
  const single = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${units}`));
  const toMonths = (n: number, unit = "month") =>
    /year|saal|sal|yr/.test(unit)
      ? n * 12
      : /week|haft/.test(unit)
        ? Math.max(1, Math.round(n / 4))
        : /day|din/.test(unit)
          ? Math.max(1, Math.ceil(n / 30))
          : n;
  if (range) return toMonths(Number(range[3]), range[4] ?? range[2] ?? "month");
  if (single) return toMonths(Number(single[1]), single[2]);
  if (/next year|agle saal/.test(text)) return 12;
  if (/this year|is saal|few months|kuch mahine/.test(text)) return 6;
  return undefined;
}

export function parseFinancing(raw: string | null | undefined): Financing | undefined {
  const t = roman(raw);
  if (!t) return undefined;
  const negated =
    /\b(not|nahi|nahin|no)\s+(yet\s+)?(been\s+)?(pre.?approv|sanction|approv)|(pre.?approv|sanction|approv)\w*\s+(nahi|nahin|not)\b/.test(t);
  // "loan approved hai" means sanctioned, same as pre-approved.
  if (/pre.?approv|sanction|\bapprov/.test(t) && !negated) return "pre_approved";
  if (/own.?fund|self.?fund|khud ke|savings|cash|no loan|loan nahi|full payment/.test(t)) return "own_funds";
  // A buyer who will take a loan but has no approval yet: "loan lena hai", "loan lunga", "approve nahi hua".
  if (/check|eligib|apply|process|baat chal|bank se|progress|approv|loan (le|lu|chahiye)|(need|take|get) a loan/.test(t)) return "checking";
  return "unknown";
}

export function parseDecisionMaker(raw: string | null | undefined): DecisionMaker | undefined {
  const t = roman(raw);
  if (!t) return undefined;
  if (/someone.?else|kisi aur|for (my )?(son|daughter|brother|parents|friend)|(bhai|beta|beti|papa|mummy|dost) ke liye/.test(t)) return "someone_else";
  if (/together|saath|dono|both|joint.?present/.test(t)) return "joint_present";
  const others = /wife|husband|spouse|patni|pati|family|parents|ghar ?wale/;
  // "main khud decide karunga": decide alone, even though "decide kar" usually means someone else decides too.
  // "main hi decide karunga", "I will decide": also alone.
  const alone = /khud|myself|alone|akela|\bself\b|\bmai?n? (hi )?decide|\bmai?n? hi\b|\bi('ll| will| would)? decide/;
  if (alone.test(t) && !others.test(t)) return "self";
  if (/wife|husband|spouse|patni|pati|family|parents|ghar ?wale|decide kar|joint.?absent/.test(t)) return "joint_absent";
  if (/self|myself|\bmain\b|khud|alone|akela|\bme\b|\bi\b/.test(t)) return "self";
  return undefined;
}

export function parseMotivation(raw: string | null | undefined): Motivation | undefined {
  const t = lower(raw);
  if (!t) return undefined;
  if (/invest|rental income|return|resale/.test(t)) return "investment";
  if (/shaadi|wedding|marri|job|transfer|shift|family badh|baby|bachch|kiray|rent se|own home|apna ghar|self.?use|end.?use|life.?event/.test(t)) return "life_event";
  return "none";
}

export function parsePossession(raw: string | null | undefined): PossessionPref | undefined {
  const t = lower(raw);
  if (!t) return undefined;
  if (/\bany\b|koi bhi|flexible|chalega|dono/.test(t)) return "any";
  if (/ready|rtm|turant shift|immediate/.test(t)) return "ready";
  if (/under.?construction|\buc\b|new launch|construction/.test(t)) return "under_construction";
  return undefined;
}

/** "around 1100 sq ft", "1,050 sqft" → 1100 / 1050 */
export function parseCarpet(raw: string | number | null | undefined): number | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (typeof raw === "number") return raw > 0 ? raw : undefined;
  const t = raw.replace(/,/g, "").toLowerCase();
  // A number next to a sq ft unit first, so "₹80,00,000 budget, 950 sqft" is 950, not a slice of the budget.
  const m = t.match(/(\d{3,5})\s*(?:sq|sft|square|carpet)/) ?? t.match(/(?<!\d)(\d{3,4})(?!\d)/);
  return m ? Number(m[1]) : undefined;
}

/** Rents where they live now: a buyer signal ("rents nearby" bonus), never a "wants to rent" disqualifier. */
export const PAYS_RENT =
  /rent se|kiray[ae] se|rents nearby|paying rent|rent de raha|rent bhar|\bon rent\b|(rent|kiray[ae]) (pe|par) reh|rented (flat|house|home|apartment|place)|\btenant\b/;

/**
 * STOP in any form ends all contact. "don't contact me" counts; "don't contact me on weekends" is a preference, not a STOP.
 * "Brochure mat bhejo" turns down one thing, "don't call me, WhatsApp karo" one channel: neither is a STOP (20 Dec live test).
 * Devanagari STOP phrases are matched as is, before the text is romanized.
 */
const OPTOUT = new RegExp(
  [
    /^(?:(?:pls|plz|please|kripya) )?stop\b(?! (?:by|at|in|for|over|ke|ki|ka|se|pe|par|kitn\w*)\b)/,
    /please stop|stop (?:messag|texting|sending|calling|contact)|unsubscribe|opt.?out/,
    /\b(?:messages?|msgs?|sms|updates?) (?:mat|na) (?:kar|bhej)(?:o|na|iye|iyega|ein|do)\b/,
    /\bmat (?:kar|bhej)o (?:messages?|msgs?|sms|updates?)\b/,
    /(?<!\b(?:brochures?|photos?|images?|pics?|pdf|links?|location|videos?|invite|otp|address|e?mail|list|plan) )\bmat bhejo\b/,
    /^(?:(?:ab|bas|please|pls|plz|ye|yeh|isko|isse|sab) )*band kar(?:o|iye| do| dijiye| dena)\b/,
    /\b(?:messages?|msgs?|sms|updates?|whatsapp|karna|bhejna)(?: (?:ab|sab|please|pls))? band kar(?:o|iye| do| dijiye| dena)\b/,
    /\b(?:remove|delete) my (?:number|contact)\b|\bmera number (?:hata|delete|remove)/,
    /don['’]?t (?:message|contact|call|text|whatsapp)(?: me)?(?: again| anymore| please)*\s*(?:$|[.!,](?!.*\b(?:whats ?app|messages?|msg|text|chat|call)\b))/,
    /मत भेजो|मैसेज मत|बंद करो|^स्टॉप/,
  ]
    .map((r) => r.source)
    .join("|"),
);

/** A shop or office as a landmark or a question about the building, not what they want to buy. */
const PLACE_NEARBY = /\b(?:commercial(?: area)?|shops?|office space|showroom|dukaan)\b(?: (?:ke|k|se) (?:paas|pass|nazdeek|kareeb|door|dur)| (?:bhi )?(?:hai|hain)\b(?! chahiye))/g;

/** "not a broker", "no brokers please" (before) and "broker nahi hoon", "rent nahi chahiye" (after). A comma ends the reach. */
const NEG_BEFORE = /(\bnot?\b|\bnahi\b|\bnahin\b|n't|\bnever\b|\bwithout\b)[\s\w-]{0,12}$/;
const NEG_AFTER = /^[\s\w]{0,10}?\b(nahi|nahin|nhi)\b/;

/** True when `re` matches somewhere in `t` without a negation next to it. */
function said(re: RegExp, t: string): boolean {
  for (const m of t.matchAll(new RegExp(re.source, "g"))) {
    const before = t.slice(Math.max(0, m.index - 16), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 16);
    if (!NEG_BEFORE.test(before) && !NEG_AFTER.test(after)) return true;
  }
  return false;
}

/** NRIs say "not in Pune": the rubric scores them (walkthrough counts as the visit), so that is not "other city". */
const ABROAD = /\bnri\b|abroad|videsh|overseas|dubai|\busa?\b|\buk\b|canada|singapore|australia/;

/**
 * Hard disqualifiers (rubric step 0), from anything the lead said. Checked before scoring.
 * Order matters: STOP beats everything, broker beats rent ("broker hoon, rent pe chahiye").
 */
export function detectDisqualifier(text: string | null | undefined): Disqualifier | undefined {
  const raw = lower(text);
  if (!raw) return undefined;
  if (OPTOUT.test(raw)) return "optout";
  const t = roman(raw);
  if (OPTOUT.test(t)) return "optout";
  if (said(/broker(?! ke (?:through|bina|thru)\b)|channel partner|\bcp\b|property (agent|dealer)|dealer hoon|agent hoon|real estate agent/, t)) return "broker";
  if (said(/competitor/, t)) return "competitor";
  if (!PAYS_RENT.test(t) && said(/\brent\b|kiray[ae] (pe|par)|\blease\b|pg chahiye|rental flat/, t)) return "rent";
  if (said(/commercial|\bshop\b|office space|dukaan|showroom/, t.replace(PLACE_NEARBY, " "))) return "commercial";
  if (said(/vacancy|naukri|hiring|job (chahiye|dhoondh|looking)|looking for (a )?job/, t)) return "job_seeker";
  if (said(/\bstudent\b|college project/, t)) return "student";
  if (!ABROAD.test(t) && /other city|doosr[ae] (city|shehar)|not in pune/.test(t)) return "other_city";
  return undefined;
}
