import {
  type Disqualifier,
  type JunkReason,
  type LeadSignals,
  type ScoreResult,
  junkPrecheck,
  scoreLead,
  whyHot,
} from "@chhaano/shared";

/**
 * 500 synthetic enquiries for the "500 → 15" demo (#14). Deterministic: the same seed gives the same
 * leads, so the dashboard number is reproducible. Scored with the shared rubric, no LLM, no Kipps.
 * The mix (repeats, junk share, reply rate, seriousness) follows the field anecdote and vendor ranges
 * in the scope doc; it is an illustration, not measured data.
 */

/** mulberry32: tiny seeded PRNG. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = [
  "Rahul", "Priya", "Amit", "Sneha", "Vikram", "Anjali", "Rohit", "Pooja", "Sanjay", "Neha", "Arjun", "Kavita", "Manish", "Divya",
  "Suresh", "Ritu", "Karan", "Meera", "Nikhil", "Shreya", "Aditya", "Swati", "Deepak", "Isha", "Gaurav", "Tanvi", "Harsh", "Pallavi",
  "Yash", "Aarti", "Omkar", "Sayali", "Prasad", "Mrunal", "Tejas", "Ketaki",
];
const LOCALITIES = ["Wakad", "Hinjewadi", "Baner", "Pimple Saudagar", "Kharadi", "Hadapsar", "Ravet", "Tathawade", "Aundh", "Viman Nagar"];
const PROJECTS = ["Demo Heights", "Demo Heights Phase 2"];
const SOURCES: [string, number][] = [
  ["99acres", 25],
  ["magicbricks", 20],
  ["meta", 24],
  ["housing", 10],
  ["google", 8],
  ["website", 6],
  ["referral", 4],
  ["walkin", 3],
];
const AGENT_DQ: [Disqualifier, number][] = [
  ["broker", 35],
  ["rent", 25],
  ["other_city", 15],
  ["commercial", 8],
  ["job_seeker", 7],
  ["student", 5],
  ["optout", 5],
];

export interface SimEnquiry {
  phone: string;
  firstName?: string;
  source: string;
  project: string;
  location: string;
  budget?: string;
  bhk?: string;
}

export interface SimLead {
  e164: string;
  enquiries: SimEnquiry[];
  junkReason?: JunkReason | `agent:${Disqualifier}`;
  replied: boolean;
  signals?: LeadSignals;
  result?: ScoreResult;
  whyHot?: string;
}

export function generateSimulation(opts: { count?: number; seed?: number } = {}): SimLead[] {
  const count = opts.count ?? 500;
  const r = rng(opts.seed ?? 2026);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] as T;
  const weighted = <T>(xs: readonly [T, number][]) => {
    let n = r() * xs.reduce((s, [, w]) => s + w, 0);
    for (const [x, w] of xs) if ((n -= w) < 0) return x;
    return xs[xs.length - 1]?.[0] as T;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

  // Random 10 digits, re-drawn until it is a real Indian mobile range (else the pre-check calls it a landline).
  const mobileNumber = () => {
    for (;;) {
      const n = `${pick(["9", "9", "8", "8", "7", "6"])}${String(int(0, 999_999_999)).padStart(9, "0")}`;
      if (!junkPrecheck({ phone: n }).isJunk) return n;
    }
  };

  // 1. Raw enquiries. ~13% are the same buyer again from another portal.
  const enquiries: SimEnquiry[] = [];
  const phones: string[] = [];
  for (let i = 0; i < count; i++) {
    const repeat = phones.length > 20 && r() < 0.13;
    let phone: string;
    if (repeat) phone = pick(phones);
    else if (r() < 0.05) phone = pick(["9999999999", "1234567890", "9876543210", "8888888888", "7777777777"]); // junk numbers portals let through
    else phone = mobileNumber();
    phones.push(phone);
    const testEntry = !repeat && r() < 0.02;
    enquiries.push({
      phone,
      firstName: testEntry ? pick(["test", "asdf", "abc"]) : r() < 0.9 ? pick(NAMES) : undefined,
      source: weighted(SOURCES),
      project: pick(PROJECTS),
      location: pick(LOCALITIES),
      budget: r() < 0.6 ? pick(["50L", "60-70L", "75 lakh", "80L", "90L", "1 Cr", "1.2 Cr", "1.5 Cr", "40 lakh"]) : undefined,
      bhk: r() < 0.7 ? pick(["1", "2", "2", "3", "3", "4"]) : undefined,
    });
  }

  // 2. Dedupe on phone, exactly as intake does.
  const groups = new Map<string, { e164: string; rows: SimEnquiry[]; junk?: JunkReason }>();
  const invalid: SimLead[] = [];
  for (const e of enquiries) {
    const check = junkPrecheck({ phone: e.phone, firstName: e.firstName });
    if (check.isJunk && !check.e164) {
      invalid.push({ e164: `invalid:${e.phone}`, enquiries: [e], junkReason: check.reason, replied: false });
      continue;
    }
    const e164 = check.e164 as string;
    const g = groups.get(e164) ?? { e164, rows: [] };
    g.rows.push(e);
    if (check.isJunk && !g.junk) g.junk = check.reason;
    groups.set(e164, g);
  }

  // 3. Each unique buyer: pre-check junk, then the WhatsApp chat (reply or not), then the rubric.
  const leads: SimLead[] = [];
  for (const g of groups.values()) {
    const first = g.rows[0] as SimEnquiry;
    if (g.junk) {
      leads.push({ e164: g.e164, enquiries: g.rows, junkReason: g.junk, replied: false });
      continue;
    }
    // ~35% never reply to the opener (vendor contact rates are 30–45%... of calls; WhatsApp does better).
    if (r() < 0.35) {
      const result = scoreLead({ replied: false, source: first.source, enquiryCount: g.rows.length });
      leads.push({ e164: g.e164, enquiries: g.rows, replied: false, result });
      continue;
    }
    // ~14% of repliers turn out to be brokers, renters, wrong city...
    if (r() < 0.14) {
      const dq = weighted(AGENT_DQ);
      const result = scoreLead({ disqualifier: dq, source: first.source });
      leads.push({ e164: g.e164, enquiries: g.rows, junkReason: `agent:${dq}`, replied: true, result });
      continue;
    }

    // Seriousness: most enquirers are early; a thin tail is ready to buy. Signals move together.
    const u = r() ** 2.1;
    const serious = u > 0.72;
    const timeline: LeadSignals["timeline"] =
      u > 0.8 ? int(1, 3) : u > 0.55 ? int(3, 6) : u > 0.3 ? int(6, 12) : r() < 0.5 ? 18 : "browsing";
    const budgetInr = r() < 0.15 ? undefined : serious ? int(72, 118) * 1e5 : int(35, 160) * 1e5;
    const signals: LeadSignals = {
      timeline,
      budgetInr,
      visitSlot: serious && r() < 0.3 ? `${pick(["Sat", "Sun"])} ${pick(["11am", "12:30pm", "4pm", "5:30pm"])}` : null,
      visitSoon: u > 0.5 && r() < 0.6,
      financing: u > 0.75 ? pick(["own_funds", "pre_approved", "checking"] as const) : pick(["checking", "unknown", "unknown"] as const),
      decisionMaker: u > 0.6 ? pick(["self", "joint_present", "joint_absent"] as const) : pick(["joint_absent", "someone_else", "self"] as const),
      bhk: first.bhk ?? (r() < 0.6 ? pick(["2", "3"]) : undefined),
      carpetSqft: r() < 0.25 ? int(650, 1400) : undefined,
      locality: first.location,
      possessionPref: pick(["any", "ready", "under_construction", "any"] as const),
      replyMinutes: u > 0.5 ? int(1, 90) : int(30, 2000),
      answers: u > 0.4 ? int(3, 7) : int(0, 3),
      replied: true,
      source: first.source,
      enquiryCount: g.rows.length,
      motivation: u > 0.5 ? pick(["life_event", "investment", "none"] as const) : pick(["none", "none", "investment"] as const),
      rentsNearby: r() < 0.12,
    };
    const result = scoreLead(signals);
    leads.push({
      e164: g.e164,
      enquiries: g.rows,
      replied: true,
      signals,
      result,
      ...(result.tier === "JUNK" ? {} : { whyHot: whyHot(result) }),
    });
  }
  return [...leads, ...invalid];
}

export function summarize(leads: SimLead[]) {
  const tiers = { HOT: 0, WARM: 0, COLD: 0, UNKNOWN: 0, JUNK: 0 };
  for (const l of leads) tiers[l.junkReason ? "JUNK" : (l.result?.tier ?? "UNKNOWN")]++;
  return { enquiries: leads.reduce((n, l) => n + l.enquiries.length, 0), unique: leads.filter((l) => !l.e164.startsWith("invalid:")).length, tiers };
}
