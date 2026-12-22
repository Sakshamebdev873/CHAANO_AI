import { normalizePhone, romanizeHindi } from "@chhaano/shared";
import type { FollowUp, Lead } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { serialize } from "../lib/background.js";
import { callWindowOpensAt } from "../lib/ist.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { recordConsent } from "./consentService.js";

/**
 * Buyer-side WhatsApp templates (#10 visit confirmation + reminder, #11 warm nurture, #12 pre-call notice).
 * Sent now (confirmation, pre-call) or planned as a FollowUp row that the worker sends when due.
 * A template whose env name is unset is written to the lead's timeline instead, like the rep card.
 */

export type TemplateKind =
  | "lead_opener"
  | "visit_confirmation"
  | "visit_reminder"
  | "warm_nurture"
  | "precall_notice"
  | "call_offer"
  | "visit_day"
  | "visit_missed"
  | "visit_feedback"
  | "updates_optin";
/**
 * Follow-ups the worker runs when due. call_offer asks a buyer who never replied whether they want a call
 * (no AI call without the buyer asking: TRAI). no_reply_call is the old automatic call: rows still in the
 * DB now send call_offer too.
 */
type Planned =
  | Extract<TemplateKind, "visit_reminder" | "warm_nurture" | "call_offer" | "visit_day" | "visit_feedback" | "updates_optin">
  | "no_reply_call"
  | "visit_check";

/**
 * Promotional follow-ups (TRAI): only within FOLLOWUP_WINDOW_DAYS of the buyer's last message, unless they
 * opted in to updates. Visit messages are the buyer's own booking (utility) and are never held back.
 */
const PROMO_KINDS = new Set(["warm_nurture", "call_offer", "no_reply_call", "updates_optin"]);

const DAY_MS = 86_400_000;

/** The buyer's last word to us: their latest message or tap, else the enquiry itself. */
const lastHeard = (lead: Partial<Pick<Lead, "lastInboundAt" | "createdAt">>) =>
  Math.max(lead.lastInboundAt?.getTime() ?? 0, lead.createdAt?.getTime() ?? 0);

/** May a promotional message go to this lead now? Opted in = yes; opted out = never; else within the window. */
export function promoAllowed(lead: Pick<Lead, "followUpOptIn" | "lastInboundAt" | "createdAt">, now = new Date()): boolean {
  if (lead.followUpOptIn === true) return true;
  if (lead.followUpOptIn === false) return false;
  return now.getTime() - lastHeard(lead) <= env.FOLLOWUP_WINDOW_DAYS * DAY_MS;
}

/** The visit-day sequence: buttons on the day, a no-show check after the slot, "kaisa laga?" after a visit. */
const VISIT_KINDS = ["visit_reminder", "visit_day", "visit_check", "visit_feedback"] as const;
const isVisitKind = (k: string) => (VISIT_KINDS as readonly string[]).includes(k);

/** Rep card after "Theek thi" / "Pasand nahi aayi" if Riya never saves the objection (fallback timer). */
export const FEEDBACK_CARD = "feedback_card";
const FEEDBACK_CARD_MINUTES = 15;

const templateName: Record<TemplateKind, () => string | undefined> = {
  lead_opener: () => env.KIPPS_OPENER_TEMPLATE,
  visit_confirmation: () => env.KIPPS_VISIT_CONFIRM_TEMPLATE,
  visit_reminder: () => env.KIPPS_VISIT_REMINDER_TEMPLATE,
  warm_nurture: () => env.KIPPS_NURTURE_TEMPLATE,
  precall_notice: () => env.KIPPS_PRECALL_TEMPLATE,
  call_offer: () => env.KIPPS_CALL_OFFER_TEMPLATE,
  visit_day: () => env.KIPPS_VISIT_DAY_TEMPLATE,
  visit_missed: () => env.KIPPS_VISIT_MISSED_TEMPLATE,
  visit_feedback: () => env.KIPPS_VISIT_FEEDBACK_TEMPLATE,
  updates_optin: () => env.KIPPS_OPTIN_TEMPLATE,
};

const IST_OFFSET_MIN = 330;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A UTC instant as IST wall-clock parts. */
export function istParts(at: Date) {
  const d = new Date(at.getTime() + IST_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return { date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`, time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`, day: DAYS[d.getUTCDay()]! };
}

/**
 * Dates for the WhatsApp agent, in the save_qualification reply: today in IST (the model does not know it),
 * and the visit as YYYY-MM-DD + HH:MM, exactly what the Google Calendar functions take.
 */
export function agentDateHints(slotText: string | null | undefined, now = new Date()): { today: string; visit_date?: string; visit_time?: string } {
  const today = istParts(now);
  const at = parseVisitSlot(slotText, now);
  if (!at) return { today: `${today.date} (${today.day})` };
  const visit = istParts(at);
  return { today: `${today.date} (${today.day})`, visit_date: visit.date, visit_time: visit.time };
}

/**
 * A visit slot as the chat wrote it → a real time. Understands ISO ("2026-12-21T11:00+05:30") and
 * "Sat 21 Dec, 11am" / "21 December 11:30 AM" (read as IST). No year: the next such date from `now`.
 * "kal 4 baje", "aaj shaam 5 baje" and Devanagari ("शनिवार शाम चार बजे") read too. An hour from 1 to 7 with no
 * am/pm is the afternoon: nobody visits a site at 4 am.
 * Anything vaguer ("kal shaam", "weekend") gives null: the slot stays text only.
 */
export function parseVisitSlot(text: string | null | undefined, now = new Date()): Date | null {
  if (!text) return null;
  const t = plainDay(/[ऀ-ॿ]/.test(text) ? romanizeHindi(text).trim() : text.trim());
  const iso = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(t);
  if (iso) {
    // An explicit offset ("…T11:00:00+05:30", "…Z") is taken as given. Anything else is IST, never the
    // server's own zone: "2026-12-20 16:00" from the calendar flow must not move 5.5 h on a UTC host.
    const rest = iso[4]!.trim();
    let ms: number;
    if (/(Z|[+-]\d{2}:?\d{2})$/i.test(rest) && rest.startsWith("T")) {
      ms = Date.parse(t);
    } else {
      const time = rest ? timeOf(rest.replace(/^T/i, "")) : { hour: 11, minute: 0 }; // no time: the demo's default visit hour
      if (!time) return null;
      ms = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), time.hour, time.minute) - IST_OFFSET_MIN * 60_000;
    }
    return Number.isFinite(ms) && new Date(ms).getUTCFullYear() >= 2026 ? new Date(ms) : null;
  }
  const date = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b(?:\s+(\d{4}))?/i.exec(t);
  if (!date || MONTHS.indexOf(date[2]!.slice(0, 3).toLowerCase()) < 0) return weekdaySlot(t, now);
  const day = Number(date[1]);
  const month = MONTHS.indexOf(date[2]!.slice(0, 3).toLowerCase());
  if (month < 0 || day < 1 || day > 31) return null;

  const rest = t.slice(date.index + date[0].length);
  const time = visitTime(rest);
  if (!time && /\d{1,2}\s*(?:[:.]\s*\d{2}|am\b|pm\b|baje\b)/i.test(rest)) return null; // a time that makes no sense
  const { hour, minute } = time ?? { hour: 11, minute: 0 }; // no time given: the demo's default visit hour

  const at = (year: number) => new Date(Date.UTC(year, month, day, hour, minute) - IST_OFFSET_MIN * 60_000);
  if (new Date(Date.UTC(2028, month, day)).getUTCMonth() !== month) return null; // "31 Feb"
  if (date[3]) return at(Number(date[3]));
  const thisYear = at(now.getUTCFullYear());
  // "21 Dec" said on 14 Dec is this year; "5 Jan" said on 14 Dec is next year. A day in the past by more than a day rolls over.
  if (thisYear.getTime() >= now.getTime() - 86_400_000) return thisYear;
  // "5 Dec" said on 19 Dec is a slip, not a visit a year from now.
  const nextYear = at(now.getUTCFullYear() + 1);
  return nextYear.getTime() - now.getTime() > FAR_DAYS * 86_400_000 ? null : nextYear;
}

const FAR_DAYS = 120;

const HINDI_DAYS: [RegExp, string][] = [
  [/\b(?:ravi[vw]aa?r|itwaa?r)\b/i, "Sunday"],
  [/\bsom[vw]aa?r\b/i, "Monday"],
  [/\bmangal[vw]aa?r\b/i, "Tuesday"],
  [/\bbudh[vw]aa?r\b/i, "Wednesday"],
  [/\bguru[vw]aa?r\b/i, "Thursday"],
  [/\bshukra[vw]aa?r\b/i, "Friday"],
  [/\bshani[vw]aa?r\b/i, "Saturday"],
];

/** "Ravivar 11 baje" → "Sunday 11 baje", "20/12 4pm" → "20 Dec 4pm" (day first, as written in India). */
function plainDay(text: string): string {
  let t = text;
  for (const [re, day] of HINDI_DAYS) t = t.replace(re, day);
  return t.replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?(?![\d/])/, (all, d: string, m: string, y?: string) => {
    const month = MONTHS[Number(m) - 1];
    return month ? `${d} ${month}${y ? ` ${y.length === 2 ? `20${y}` : y}` : ""}` : all;
  });
}

/**
 * "kal 4 baje" → "Sun 20 Dec, 4pm" for the rep's card and the dashboard: read a day later, "kal" is the wrong day.
 * A slot that already names its date, or has no clear time, stays as the buyer said it.
 */
export function datedSlot(text: string, at: Date | null): string {
  if (!at || /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(text)) return text;
  const d = new Date(at.getTime() + IST_OFFSET_MIN * 60_000);
  const month = MONTHS[d.getUTCMonth()]!;
  const minute = d.getUTCMinutes();
  const hour = `${d.getUTCHours() % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${d.getUTCHours() < 12 ? "am" : "pm"}`;
  return `${DAYS[d.getUTCDay()]!.slice(0, 3)} ${d.getUTCDate()} ${month[0]!.toUpperCase()}${month.slice(1)}, ${hour}`;
}

/** The site shows people round in the day. A little wider than the slots we offer, so "10am" or "6:30pm" still works. */
const OPEN_HOUR = 9;
const CLOSE_HOUR = 20;

/**
 * Why this slot can't be booked: "past" (gone, or no such date) or "closed" (the site is shut then).
 * Null = fine, or a slot without a clear time ("Sunday"), which the rep settles on the call.
 */
export function slotProblem(text: string, now = new Date()): "past" | "closed" | null {
  const at = parseVisitSlot(text, now);
  if (at) {
    if (at.getTime() <= now.getTime()) return "past";
    const hour = new Date(at.getTime() + IST_OFFSET_MIN * 60_000).getUTCHours();
    return hour < OPEN_HOUR || hour >= CLOSE_HOUR ? "closed" : null;
  }
  const t = plainDay(romanizeHindi(text));
  if (/\b(?:aaj|today)\b/i.test(t) && visitTime(t)) return "past"; // "aaj 11am" said at 4 pm
  // A full date that could not be read as a coming day: "5 Dec" on 19 Dec, "31 Feb".
  const date = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/i.exec(t);
  return date && MONTHS.indexOf(date[2]!.slice(0, 3).toLowerCase()) >= 0 ? "past" : null;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Hour and minute from "4pm", "11:30 am", "16:00", "shaam 4 baje" (shaam/raat = pm). Null when there is no time. */
function timeOf(text: string): { hour: number; minute: number } | null {
  const ampm = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(text);
  const h24 = /\b(\d{1,2})[:.](\d{2})\b/.exec(text);
  const baje = /\b(\d{1,2})(?:[:.](\d{2}))?\s*baje\b/i.exec(text);
  const m = ampm ?? h24 ?? baje;
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const suffix = ampm ? m[3]!.toLowerCase() : null;
  if (suffix === "pm" && hour < 12) hour += 12;
  if (suffix === "am" && hour === 12) hour = 0;
  if (!suffix && !h24 && /\b(shaam|sham|raat|dopahar|evening|afternoon)\b/i.test(text) && hour < 12) hour += 12;
  return hour > 23 || minute > 59 ? null : { hour, minute };
}

/** timeOf for a buyer's own words: "4 baje" or "5:30" with no am/pm, subah or a leading zero is the afternoon. */
function visitTime(text: string): { hour: number; minute: number } | null {
  const time = timeOf(text);
  if (!time) return null;
  const plain = !/\b\d{1,2}(?:[:.]\d{2})?\s*(am|pm)\b|\b(subah|morning|raat)\b|\b0\d[:.]/i.test(text);
  return plain && time.hour >= 1 && time.hour <= 7 ? { hour: time.hour + 12, minute: time.minute } : time;
}

const RELATIVE_DAY: [RegExp, number][] = [
  [/\b(aaj|today)\b/i, 0],
  [/\b(parso|parson|day after tomorrow)\b/i, 2],
  [/\b(kal|tomorrow)\b/i, 1],
];

/** "kal 4 baje", "aaj shaam 5 baje", "tomorrow 11am" → that day, IST. Null without a time, or once it has passed. */
function relativeSlot(text: string, now: Date): Date | null {
  const add = RELATIVE_DAY.find(([re]) => re.test(text))?.[1];
  const time = add === undefined ? null : visitTime(text);
  if (add === undefined || !time) return null;
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const at = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + add, time.hour, time.minute) - IST_OFFSET_MIN * 60_000);
  return at.getTime() > now.getTime() ? at : null;
}

/** "Saturday 4pm", "Sun 11am": the next such day (today if that time is still ahead), IST. */
function weekdaySlot(text: string, now: Date): Date | null {
  const wd = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday|s|r|rs|ur|nes)?\b/i.exec(text);
  if (!wd) return relativeSlot(text, now);
  const time = visitTime(text);
  if (!time) return null;
  const target = WEEKDAYS.indexOf(wd[1]!.toLowerCase());
  const istNow = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  for (let add = 0; add < 8; add++) {
    const d = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + add, time.hour, time.minute));
    const at = new Date(d.getTime() - IST_OFFSET_MIN * 60_000);
    if (d.getUTCDay() === target && at.getTime() > now.getTime()) return at;
  }
  return null;
}

const istTime = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** "11:00 am" → "11:00 AM", as the reminder template's sample has it. */
export const timeText = (d: Date) => istTime.format(d).toUpperCase();

const bhkText = (bhk: string | null) => (!bhk ? null : /bhk/i.test(bhk) ? bhk.replace(/\s*bhk/i, " BHK").trim() : `${bhk} BHK`);

/**
 * What lead_opener's {{2}} quotes: always our project and its locality ("Demo Heights, Wakad"). The template's
 * fixed text and the agent only know PROJECT_NAME, and the buyer's own project or area would contradict them.
 */
function enquiryAbout(): string {
  return `${env.PROJECT_NAME}, ${env.PROJECT_LOCALITY}`;
}

/** Body parameters in the order the approved templates number them ({{1}}, {{2}}, ...). */
export function templateParams(
  kind: TemplateKind,
  lead: Pick<Lead, "firstName" | "visitSlot" | "visitSlotText" | "bhk"> & Partial<Pick<Lead, "project" | "location">>,
): string[] {
  const name = lead.firstName?.trim() || "ji";
  switch (kind) {
    case "lead_opener":
      return [name, enquiryAbout()];
    case "visit_confirmation":
      return [env.PROJECT_NAME, lead.visitSlotText ?? "", env.PROJECT_ADDRESS, env.PROJECT_RERA];
    case "visit_reminder":
      return [lead.visitSlot ? timeText(lead.visitSlot) : (lead.visitSlotText ?? ""), env.PROJECT_NAME, env.PROJECT_ADDRESS, env.PROJECT_MAP_URL];
    case "warm_nurture":
      return [name, bhkText(lead.bhk) ?? env.PROJECT_NAME, env.PROJECT_PAYMENT_PLAN, env.PROJECT_POSSESSION, env.PROJECT_RERA];
    case "precall_notice":
    case "call_offer":
    case "visit_missed":
    case "visit_feedback":
    case "updates_optin":
      return [name, env.PROJECT_NAME];
    case "visit_day":
      return [name, lead.visitSlot ? timeText(lead.visitSlot) : (lead.visitSlotText ?? ""), env.PROJECT_NAME, env.PROJECT_ADDRESS];
  }
}

/** When a planned follow-up is due, or null when it should not be planned at all. */
export function followUpDue(kind: Planned, lead: Pick<Lead, "visitSlot"> & Partial<Pick<Lead, "lastInboundAt" | "createdAt">>, now = new Date()): Date | null {
  const demo = env.FOLLOWUP_DEMO_MINUTES;
  // Demo: the visit-day sequence fires in order, N minutes apart, whatever the slot says. Not the no-show check:
  // "aaj ki visit ho nahi payi" minutes after booking a visit for next week is simply wrong, so it keeps the real time.
  if (demo && kind !== "visit_check") {
    // The reminder says "kal" and visit_day says "aaj", so they must not land together.
    const step = kind === "visit_day" ? 2 : kind === "visit_feedback" ? 4 : 1;
    return new Date(now.getTime() + step * demo * 60_000);
  }
  if (kind === "no_reply_call" || kind === "call_offer") return new Date(now.getTime() + env.NO_REPLY_CALL_MINUTES * 60_000);
  if (kind === "warm_nurture") return new Date(now.getTime() + env.NURTURE_DELAY_HOURS * 3_600_000);
  // A day before the 7-day window closes: "updates chahiye?"
  if (kind === "updates_optin") return new Date(Math.max(now.getTime(), (lastHeard(lead) || now.getTime()) + env.OPTIN_ASK_DAYS * DAY_MS));
  if (!lead.visitSlot || lead.visitSlot.getTime() <= now.getTime()) return null;
  const slot = lead.visitSlot.getTime();
  if (kind === "visit_check") return new Date(slot + env.VISIT_NOSHOW_MINUTES * 60_000);
  if (kind === "visit_feedback") return new Date(slot + env.VISIT_FEEDBACK_HOURS * 3_600_000);
  if (kind === "visit_day") return new Date(Math.max(now.getTime(), slot - env.VISIT_DAY_HOURS * 3_600_000));
  const due = lead.visitSlot.getTime() - env.VISIT_REMINDER_HOURS * 3_600_000;
  if (due >= now.getTime()) return new Date(due);
  // Under VISIT_REMINDER_HOURS away. The approved visit_reminder says "kal", so it only goes when the visit is
  // tomorrow (IST). A visit later today gets none: the confirmation has only just gone out.
  return istParts(lead.visitSlot).date === istParts(new Date(now.getTime() + 86_400_000)).date ? now : null;
}

export type SendOutcome = "sent" | "logged" | "failed" | "optout";

/**
 * Did the buyer say STOP on WhatsApp (button or text)? Then the lead is OPTOUT from now on, whether or not
 * Riya saved it: nothing more goes out. Could not check (Kipps down) = carry on; Riya's own save still counts.
 */
export async function stoppedOnWhatsApp(lead: Lead): Promise<boolean> {
  if (lead.stage === "OPTOUT") return true;
  if (lead.isSimulated || !env.KIPPS_WHATSAPP_AGENT_ID || !kipps.isConfigured()) return false;
  let at: Date | null;
  try {
    at = await kipps.buyerStopAt(lead.phone);
  } catch (err) {
    logger.warn({ leadId: lead.id, err: err instanceof Error ? err.message : String(err) }, "STOP check failed");
    return false;
  }
  if (!at) return false;
  await optOut(lead.id, at);
  return true;
}

/** The buyer said STOP: close the lead, log it, and take its hot-lead tag off in Kipps, so no campaign there reaches them. */
export async function optOut(leadId: string, at: Date): Promise<void> {
  const moved = await prisma.lead.updateMany({ where: { id: leadId, stage: { not: "OPTOUT" } }, data: { stage: "OPTOUT", tier: "JUNK" } });
  if (moved.count === 0) return;
  await prisma.event.create({ data: { leadId, type: "lead.optout", payload: { source: "whatsapp_stop", at: at.toISOString() } } });
  await recordConsent(leadId, "optout", "whatsapp_stop", { at: at.toISOString() });
  const { refreshKippsContact } = await import("./kippsSync.js");
  refreshKippsContact(leadId);
}

/** Send one buyer template now. Every outcome lands on the lead's timeline as template.<outcome>. */
/** `to`: another number for this one send (demo: the precall_notice goes to DEMO_CALL_TO with the call). */
export async function sendBuyerTemplate(lead: Lead, kind: TemplateKind, to = lead.phone): Promise<{ outcome: SendOutcome; error?: string }> {
  const name = templateName[kind]();
  const params = templateParams(kind, lead);
  if (!name || !env.KIPPS_WHATSAPP_AGENT_ID || !kipps.isConfigured()) {
    await prisma.event.create({ data: { leadId: lead.id, type: "template.logged", payload: { kind, params, reason: "template_not_configured" } } });
    return { outcome: "logged" };
  }
  // The buyer's own STOP only: a demo number saying STOP must not opt the lead out.
  if (to === lead.phone && (await stoppedOnWhatsApp(lead))) {
    await prisma.event.create({ data: { leadId: lead.id, type: "template.skipped", payload: { kind, template: name, reason: "optout" } } });
    return { outcome: "optout" };
  }
  try {
    const { messageId } = await kipps.sendTemplate({ to, templateName: name, bodyParams: params });
    // Accepted by Meta, not yet delivered: the worker's delivery check adds template.delivered / .undelivered.
    await prisma.event.create({ data: { leadId: lead.id, type: "template.sent", payload: { kind, template: name, params, messageId, sentTo: to } } });
    return { outcome: "sent" };
  } catch (err) {
    const message = err instanceof KippsError ? err.message : String(err);
    // Kipps says why in the body (unknown template, not approved, bad params): keep it for the timeline.
    const body = err instanceof KippsError && err.body != null ? JSON.stringify(err.body).slice(0, 500) : null;
    logger.error({ leadId: lead.id, kind, message, body }, "buyer template failed");
    await prisma.event.create({ data: { leadId: lead.id, type: "template.failed", payload: { kind, template: name, message, body } } });
    return { outcome: "failed", error: message };
  }
}

export type OpenerOutcome = SendOutcome | "skipped:not_new" | "skipped:not_configured" | "skipped:daily_cap";

/**
 * The first WhatsApp to a new lead from the form or an upload (#4): lead_opener, then Riya takes the reply.
 * Only a NEW lead gets it, once: the claim flips NEW → CONTACTED before sending, so a repeat enquiry or two
 * syncs at once never send it twice. A failed send puts the lead back to NEW, so its next enquiry retries.
 * The caller has already checked consent, junk and simulated.
 */
export async function sendLeadOpener(lead: Lead, now = new Date()): Promise<OpenerOutcome> {
  if (lead.stage !== "NEW") return "skipped:not_new";
  if (!env.KIPPS_OPENER_TEMPLATE || !env.KIPPS_WHATSAPP_AGENT_ID || !kipps.isConfigured()) return "skipped:not_configured";

  const sentToday = await prisma.event.count({
    where: { type: "template.sent", createdAt: { gte: new Date(now.getTime() - 86_400_000) }, payload: { path: ["kind"], equals: "lead_opener" } },
  });
  if (sentToday >= env.OPENER_DAILY_CAP) {
    await prisma.event.create({ data: { leadId: lead.id, type: "template.logged", payload: { kind: "lead_opener", reason: "daily_cap", cap: env.OPENER_DAILY_CAP } } });
    return "skipped:daily_cap";
  }

  const claimed = await prisma.lead.updateMany({ where: { id: lead.id, stage: "NEW" }, data: { stage: "CONTACTED" } });
  if (claimed.count === 0) return "skipped:not_new";

  const result = await sendBuyerTemplate(lead, "lead_opener");
  if (result.outcome === "sent") await prisma.lead.updateMany({ where: { id: lead.id, firstContactAt: null }, data: { firstContactAt: new Date() } });
  if (result.outcome !== "sent") await prisma.lead.updateMany({ where: { id: lead.id, stage: "CONTACTED" }, data: { stage: "NEW" } });
  // No reply by then → "shall we call you?" (the worker checks for a reply first). The call itself waits for the buyer's tap.
  else await plan(lead, "call_offer", now);
  return result.outcome;
}

/** A "no rep called in time" voice call that fell at night, held as a follow-up until the morning. */
export const NO_ACK_CALL = "no_ack_call";

/** Hold a night-time no-ack call until `until` (one per lead: a later timeout just moves the same row). */
export async function holdNoAckCall(leadId: string, until: Date): Promise<void> {
  await prisma.followUp.upsert({
    where: { leadId_kind: { leadId, kind: NO_ACK_CALL } },
    create: { leadId, kind: NO_ACK_CALL, dueAt: until },
    update: { dueAt: until, status: "PENDING", sentAt: null, error: null },
  });
}

export type CallOutcome = "started" | "failed" | "not_configured" | "not_callable" | "deferred";

/**
 * Why a buyer is being called. Only these: the buyer tapped "Haan, call karo", asked Riya in the chat, or the
 * dashboard's demo button. Timers and a rep who never called only offer a call (offerCall).
 */
export type CallVia = "buyer_tap" | "chat_request" | "demo";

/** A call the buyer asked for at night, held until the morning (one per lead). */
export const REQUESTED_CALL = "requested_call";

/** Within this window one buyer request makes one call, even if both the tap watcher and Riya's save report it. */
const CALL_REQUEST_DEDUPE_MS = 10 * 60_000;

/** DEMO_CALL_TO as E.164, or undefined when unset or not a valid number. */
export function demoCallTo(): string | undefined {
  const n = normalizePhone(env.DEMO_CALL_TO);
  return n.ok ? n.e164 : undefined;
}

/**
 * The buyer never answered (or no rep acked in time, via "rep_no_ack"): call with the Kipps voicebot, and once Kipps has accepted the call send the
 * heads-up (precall_notice), so it lands while the phone rings. A call that never starts sends no notice:
 * the buyer is never told "we're calling you" for nothing. The notice failing never undoes the call.
 * Every outcome lands on the timeline.
 */
export async function startNoReplyCall(
  lead: Lead,
  via: CallVia,
  now = new Date(),
  /** The approved notice says "shayad message miss ho gaya": wrong for a buyer who asked for a call seconds ago. */
  notice = true,
): Promise<{ outcome: CallOutcome; precall?: SendOutcome; error?: string; status?: number | null; until?: Date }> {
  // Demo: the call rings DEMO_CALL_TO (your own phone), so a demo or simulated lead can be called too.
  const demoTo = demoCallTo();
  if (lead.stage === "OPTOUT" || lead.stage === "JUNK") return { outcome: "not_callable" };
  if (!demoTo && (!lead.consentAt || lead.isSimulated)) return { outcome: "not_callable" };
  // No buyer is called at night (default 9 pm–9 am IST). The demo phone is yours, so it rings any time.
  const until = demoTo ? null : callWindowOpensAt(now, env.CALL_START_HOUR, env.CALL_END_HOUR);
  if (until) {
    await prisma.event.create({ data: { leadId: lead.id, type: "call.deferred", payload: { via, until: until.toISOString() } } });
    return { outcome: "deferred", until };
  }
  if (await stoppedOnWhatsApp(lead)) return { outcome: "not_callable" };
  if (!env.KIPPS_VOICEBOT_ID || !kipps.isConfigured()) {
    await prisma.event.create({ data: { leadId: lead.id, type: "call.logged", payload: { via, reason: "voicebot_not_configured" } } });
    return { outcome: "not_configured" };
  }
  try {
    const call = await kipps.phoneCall(demoTo ?? lead.phone, lead.firstName ?? "Chhaano");
    await prisma.event.create({
      data: { leadId: lead.id, type: "call.started", payload: { via, ...(demoTo ? { demoTo: `…${demoTo.slice(-4)}` } : {}), response: (call ?? null) as never } },
    });
    if (!notice) return { outcome: "started" };
    const precall = (await sendBuyerTemplate(lead, "precall_notice", demoTo ?? lead.phone)).outcome;
    return { outcome: "started", precall };
  } catch (err) {
    // Kipps says why in the body (e.g. no calling number on the account): keep it for the timeline.
    const detail =
      err instanceof KippsError
        ? { message: err.message, status: err.status ?? null, body: err.body != null ? JSON.stringify(err.body).slice(0, 500) : null }
        : { message: String(err), status: null };
    logger.error({ leadId: lead.id, ...detail }, "voice call failed");
    await prisma.event.create({ data: { leadId: lead.id, type: "call.failed", payload: { via, ...detail } } });
    return { outcome: "failed", error: detail.message, status: detail.status };
  }
}

/**
 * Ask the buyer whether they want a call (call_offer, buttons "Haan, call karo" / "WhatsApp pe hi theek"),
 * instead of calling them: a buyer who never replied, or whose rep never called back. `call.offered` keeps
 * the reason on the timeline.
 */
export async function offerCall(lead: Lead, via: "no_reply" | "rep_no_ack"): Promise<SendOutcome> {
  const { outcome } = await sendBuyerTemplate(lead, "call_offer");
  await prisma.event.create({ data: { leadId: lead.id, type: "call.offered", payload: { via, outcome } } });
  return outcome;
}

/**
 * The buyer asked for a call (tap or chat): log the consent, then call. Asked at night: held until the
 * morning as a requested_call follow-up. Reported twice within minutes (the tap and Riya's save): called once.
 */
export function callOnRequest(lead: Lead, via: Extract<CallVia, "buyer_tap" | "chat_request">, now = new Date()): Promise<CallOutcome | "duplicate"> {
  // One at a time per lead: the tap watcher and Riya's save often report the same request within seconds,
  // and the call takes ~5 s to start, so both could otherwise find no earlier call and ring twice.
  return serialize(`call:${lead.id}`, () => callOnce(lead, via, now));
}

async function callOnce(lead: Lead, via: Extract<CallVia, "buyer_tap" | "chat_request">, now: Date): Promise<CallOutcome | "duplicate"> {
  const recent = await prisma.event.findFirst({
    where: {
      leadId: lead.id,
      type: { in: ["call.started", "call.logged", "call.deferred", "call.failed"] },
      createdAt: { gte: new Date(now.getTime() - CALL_REQUEST_DEDUPE_MS) },
      OR: [{ payload: { path: ["via"], equals: "buyer_tap" } }, { payload: { path: ["via"], equals: "chat_request" } }],
    },
    select: { id: true },
  });
  if (recent) return "duplicate";
  await recordConsent(lead.id, "call_request", via, { at: now.toISOString() });
  const call = await startNoReplyCall(lead, via, now, false);
  if (call.outcome === "deferred" && call.until) {
    await prisma.followUp.upsert({
      where: { leadId_kind: { leadId: lead.id, kind: REQUESTED_CALL } },
      create: { leadId: lead.id, kind: REQUESTED_CALL, dueAt: call.until },
      update: { dueAt: call.until, status: "PENDING", sentAt: null, error: null },
    });
  }
  return call.outcome;
}

/** Null when a call now is fine, else when the calling window opens (IST). The demo phone rings any time. */
export function callHeldUntil(now = new Date()): Date | null {
  return demoCallTo() ? null : callWindowOpensAt(now, env.CALL_START_HOUR, env.CALL_END_HOUR);
}

/**
 * Did the buyer reply since `since`? Our stage moving past CONTACTED means Riya saved answers. Before that,
 * Kipps' conversation shows any message the buyer sent ("Haan, details bhejo" too). Null = could not tell.
 */
/** A failed Kipps reply check is tried again this often, this many times in all, before the offer is dropped. */
const REPLY_CHECK_TRIES = 3;
const REPLY_RETRY_MS = 5 * 60_000;

async function buyerReplied(lead: Lead, since: Date): Promise<boolean | null> {
  if (lead.stage !== "CONTACTED") return true;
  // Our own records first: a tap, or a save by Riya, since then means the buyer answered. No need to ask Kipps.
  if (lead.lastInboundAt && lead.lastInboundAt >= since) return true;
  const ours = await prisma.event.findFirst({
    where: { leadId: lead.id, createdAt: { gte: since }, OR: [{ type: "buyer.tap" }, { type: "qual.saved", payload: { path: ["source"], equals: "KIPPS_AGENT" } }] },
    select: { id: true },
  });
  if (ours) return true;
  try {
    const last = await kipps.lastBuyerMessageAt(lead.phone);
    return Boolean(last && last.getTime() >= since.getTime());
  } catch (err) {
    logger.warn({ leadId: lead.id, err: err instanceof Error ? err.message : String(err) }, "reply check failed");
    return null;
  }
}

/**
 * The buyer tapped "Reschedule": the old slot's messages ("aaj 4 PM visit hai", "visit ho nahi payi") must not
 * go out while Riya asks for a new one. Unless a new slot was already saved after the tap (taps are read late).
 */
export async function pauseVisit(leadId: string, tappedAt: Date): Promise<void> {
  const moved = await prisma.event.findFirst({
    where: { leadId, type: "followup.planned", createdAt: { gt: tappedAt }, payload: { path: ["kind"], equals: "visit_check" } },
    select: { id: true },
  });
  if (moved) return;
  await prisma.followUp.updateMany({ where: { leadId, kind: { in: [...VISIT_KINDS] }, status: "PENDING" }, data: { status: "SKIPPED", error: "rescheduling" } });
}

/** True while a "Reschedule" tap still waits for its new slot (nothing planned since). */
export async function rescheduleOpen(leadId: string): Promise<boolean> {
  const last = await prisma.event.findFirst({
    where: { leadId, OR: [{ type: "visit.reschedule_requested" }, { type: "followup.planned", payload: { path: ["kind"], equals: "visit_check" } }] },
    orderBy: { createdAt: "desc" },
    select: { type: true },
  });
  return last?.type === "visit.reschedule_requested";
}

/** Plan (or re-plan) a follow-up. A new visit slot moves a reminder that has not gone out yet. */
async function plan(lead: Lead, kind: Planned, now: Date): Promise<FollowUp | null> {
  const dueAt = followUpDue(kind, lead, now);
  if (!dueAt) {
    // A visit moved to a time we cannot read: nothing may still fire for the old slot.
    if (isVisitKind(kind)) {
      await prisma.followUp.updateMany({ where: { leadId: lead.id, kind, status: "PENDING" }, data: { status: "SKIPPED", error: "slot_changed" } });
    }
    await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind, reason: "visit_today_past_or_unknown", slot: lead.visitSlotText } } });
    return null;
  }
  const existing = await prisma.followUp.findUnique({ where: { leadId_kind: { leadId: lead.id, kind } } });
  // Being sent right now: leave it. Already sent or skipped: the visit sequence for a moved visit runs again, a nurture never does.
  if (existing && (existing.status === "SENDING" || (existing.status !== "PENDING" && !isVisitKind(kind)))) return existing;
  const row = await prisma.followUp.upsert({
    where: { leadId_kind: { leadId: lead.id, kind } },
    create: { leadId: lead.id, kind, dueAt },
    update: { dueAt, status: "PENDING", sentAt: null, error: null },
  });
  await prisma.event.create({ data: { leadId: lead.id, type: "followup.planned", payload: { kind, dueAt: dueAt.toISOString() } } });
  return row;
}

/**
 * After a qualification save. `before` is the lead as it was, `after` as it is now.
 * New or changed visit slot → confirmation now, reminder planned. Lead turned WARM → nurture planned.
 */
export async function afterQualification(before: Lead, after: Lead, now = new Date()): Promise<void> {
  if (after.stage === "OPTOUT" || after.stage === "JUNK") return;
  const newSlot = Boolean(after.visitSlotText) && (after.visitSlotText !== before.visitSlotText || after.visitSlot?.getTime() !== before.visitSlot?.getTime());
  if (newSlot) {
    await sendBuyerTemplate(after, "visit_confirmation");
    for (const kind of VISIT_KINDS) await plan(after, kind, now);
  }
  if (after.tier === "WARM" && before.tier !== "WARM") await plan(after, "warm_nurture", now);
  // Not buying soon: before the 7-day window closes, ask whether they want updates (once, if never answered).
  if ((after.tier === "WARM" || after.tier === "COLD") && before.tier !== after.tier && after.followUpOptIn == null) {
    await plan(after, "updates_optin", now);
  }
}

const FEEDBACK_WHY: Record<string, string> = {
  good: "Visit feedback: bahut achhi. Booking ke liye call karein",
  ok: "Visit feedback: theek thi. Call karke objection samjhein",
  bad: "Visit feedback: pasand nahi aayi. Call karke objection samjhein",
};

/** The post-visit rep card. Opens a new escalation even if the pre-visit one was acked. */
export async function openFeedbackCard(lead: Pick<Lead, "id" | "visitFeedback">): Promise<void> {
  const why = FEEDBACK_WHY[lead.visitFeedback ?? ""] ?? "Visit feedback";
  await prisma.event.create({ data: { leadId: lead.id, type: "visit.feedback_card", payload: { feedback: lead.visitFeedback } } });
  const { openEscalation } = await import("./escalationService.js");
  await openEscalation(lead.id, { why, afterAck: true });
}

/**
 * "Theek thi" / "Pasand nahi aayi": Riya asks what they did not like, and the card waits for that answer
 * (so the brief carries it). This row sends it anyway after FEEDBACK_CARD_MINUTES.
 */
export async function planFeedbackCard(leadId: string, now = new Date(), tappedAt = now): Promise<void> {
  // The tap is read up to a tick late, so a quick buyer's reason may be saved already: then the card goes now.
  const told = await prisma.event.findFirst({ where: { leadId, type: "visit.objection", createdAt: { gte: tappedAt } }, select: { id: true } });
  if (told) return openFeedbackCard(await prisma.lead.findUniqueOrThrow({ where: { id: leadId } }));
  const dueAt = new Date(now.getTime() + (env.FOLLOWUP_DEMO_MINUTES ?? FEEDBACK_CARD_MINUTES) * 60_000);
  await prisma.followUp.upsert({
    where: { leadId_kind: { leadId, kind: FEEDBACK_CARD } },
    create: { leadId, kind: FEEDBACK_CARD, dueAt },
    update: { dueAt, status: "PENDING", sentAt: null, error: null },
  });
}

/** Riya saved the objection: send the waiting feedback card now, once (claims the fallback row). */
export async function objectionSaved(lead: Pick<Lead, "id" | "visitFeedback">): Promise<boolean> {
  const claimed = await prisma.followUp.updateMany({ where: { leadId: lead.id, kind: FEEDBACK_CARD, status: "PENDING" }, data: { status: "SENT", sentAt: new Date(), error: "objection_saved" } });
  if (claimed.count === 0) return false;
  await openFeedbackCard(lead);
  return true;
}

const sendStatus = (o: SendOutcome) => (o === "sent" ? "SENT" : o === "logged" ? "LOGGED" : o === "optout" ? "SKIPPED" : "FAILED");

/** Offers to the buyer wait for calling hours too: no "shall we call you?" at 11 pm. True = moved to the morning. */
async function heldForMorning(followUpId: string, leadId: string, kind: string, now: Date): Promise<boolean> {
  const until = callHeldUntil(now);
  if (!until) return false;
  await prisma.followUp.update({ where: { id: followUpId }, data: { status: "PENDING", dueAt: until } });
  await prisma.event.create({ data: { leadId, type: "followup.deferred", payload: { kind, until: until.toISOString() } } });
  return true;
}

/**
 * Worker tick: send every PENDING follow-up past dueAt. Claiming flips PENDING → SENDING with a
 * conditional update, so two ticks never send one twice. A lead that has since opted out, gone junk,
 * or (for nurture) left WARM is skipped.
 */
export async function sendDueFollowUps(now = new Date()): Promise<number> {
  const due = await prisma.followUp.findMany({ where: { status: "PENDING", dueAt: { lte: now } }, include: { lead: true }, take: 50, orderBy: { dueAt: "asc" } });
  let sent = 0;
  for (const f of due) {
    const claimed = await prisma.followUp.updateMany({ where: { id: f.id, status: "PENDING" }, data: { status: "SENDING" } });
    if (claimed.count === 0) continue;
    try {
      if (await runFollowUp(f, now)) sent++;
    } catch (err) {
      // One bad row must not hold up the rest, nor sit in SENDING for ever. Not retried: part of it may have gone out.
      const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
      logger.error({ err, followUpId: f.id, kind: f.kind }, "follow-up failed");
      await prisma.followUp.updateMany({ where: { id: f.id, status: "SENDING" }, data: { status: "FAILED", error: message } }).catch(() => undefined);
    }
  }
  return sent;
}

/**
 * Rows a crash or restart left in SENDING: sent if the timeline shows the template went out, else back in line.
 * Runs once when the worker starts, before its first tick (one worker per deployment).
 */
export async function recoverInterrupted(): Promise<number> {
  const stuck = await prisma.followUp.findMany({ where: { status: "SENDING" }, take: 200 });
  for (const f of stuck) {
    const went = await prisma.event.findFirst({
      where: { leadId: f.leadId, type: "template.sent", createdAt: { gte: f.dueAt }, payload: { path: ["kind"], equals: f.kind } },
      select: { createdAt: true },
    });
    await prisma.followUp.updateMany({ where: { id: f.id, status: "SENDING" }, data: went ? { status: "SENT", sentAt: went.createdAt } : { status: "PENDING" } });
  }
  return stuck.length;
}

/** One claimed follow-up. True = something was sent or done, false = skipped or moved. */
async function runFollowUp(f: FollowUp & { lead: Lead }, now: Date): Promise<boolean> {
  const { lead } = f;
  const stale =
    lead.stage === "OPTOUT" || lead.stage === "JUNK"
      ? "lead_closed"
      : f.kind === "warm_nurture" && lead.tier !== "WARM"
        ? "no_longer_warm"
        : isVisitKind(f.kind) && !lead.visitSlotText
          ? "no_visit"
          : null;
  if (stale) {
    await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: stale } });
    await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind: f.kind, reason: stale } } });
    return false;
  }

  if (PROMO_KINDS.has(f.kind) && !promoAllowed(lead, now)) {
    await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: "outside_7_day_window" } });
    await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind: f.kind, reason: "outside_7_day_window" } } });
    return false;
  }

  if (f.kind === "updates_optin") {
    // Already answered: nothing to ask. Heard from the buyer since it was planned: ask later, before the new window ends.
    if (lead.followUpOptIn != null) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: "already_answered" } });
      return false;
    }
    const askAt = lastHeard(lead) + env.OPTIN_ASK_DAYS * DAY_MS;
    if (!env.FOLLOWUP_DEMO_MINUTES && askAt > now.getTime() + 60_000) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "PENDING", dueAt: new Date(askAt) } });
      return false;
    }
  }

  if (f.kind === "call_offer" || f.kind === "no_reply_call") {
    // Only for a buyer who never answered. Could not check = do not send either.
    const replied = await buyerReplied(lead, f.createdAt);
    if (replied === null) {
      // Kipps slow or down: ask again in a few minutes rather than lose the offer (22 Dec: one failed check dropped it).
      const tries = Number(/^reply_check_retry:(\d+)$/.exec(f.error ?? "")?.[1] ?? 0) + 1;
      if (tries < REPLY_CHECK_TRIES) {
        await prisma.followUp.update({ where: { id: f.id }, data: { status: "PENDING", dueAt: new Date(now.getTime() + REPLY_RETRY_MS), error: `reply_check_retry:${tries}` } });
        await prisma.event.create({ data: { leadId: lead.id, type: "followup.delayed", payload: { kind: f.kind, reason: "reply_check_failed", try: tries } } });
        return false;
      }
    }
    if (replied !== false) {
      const reason = replied ? "buyer_replied" : "reply_check_failed";
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: reason } });
      await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind: f.kind, reason } } });
      return false;
    }
    if (await heldForMorning(f.id, lead.id, f.kind, now)) return false;
    const outcome = await offerCall(lead, "no_reply");
    await prisma.followUp.update({ where: { id: f.id }, data: { status: sendStatus(outcome), sentAt: new Date(), error: outcome === "failed" ? "send_failed" : null } });
    return true;
  }

  if (f.kind === NO_ACK_CALL) {
    // Held from the night before: offer a call only if no rep has called the buyer since.
    const acked = await prisma.escalation.findFirst({ where: { leadId: lead.id, status: "ACKED", ackedAt: { gte: f.createdAt } }, select: { id: true } });
    if (acked) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: "rep_acked" } });
      await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind: f.kind, reason: "rep_acked" } } });
      return false;
    }
    if (await heldForMorning(f.id, lead.id, f.kind, now)) return false;
    const outcome = await offerCall(lead, "rep_no_ack");
    await prisma.followUp.update({ where: { id: f.id }, data: { status: sendStatus(outcome), sentAt: new Date(), error: outcome === "failed" ? "send_failed" : null } });
    return true;
  }

  if (f.kind === "visit_check") {
    // An hour after the slot: did the buyer tap "Pahunch gaya"? No → "visit ho nahi payi, naya time chuniye".
    if (lead.visitAttendedAt) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: "attended" } });
      return false;
    }
    await prisma.event.create({ data: { leadId: lead.id, type: "visit.no_show", payload: { slot: lead.visitSlotText } } });
    const result = await sendBuyerTemplate(lead, "visit_missed");
    await prisma.followUp.update({ where: { id: f.id }, data: { status: sendStatus(result.outcome), sentAt: new Date(), error: result.error ?? null } });
    return true;
  }

  if (f.kind === "visit_feedback" && !lead.visitAttendedAt) {
    await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: "not_attended" } });
    return false;
  }

  if (f.kind === FEEDBACK_CARD) {
    // "Theek thi" / "Pasand nahi aayi" and Riya never saved the objection: the rep gets the card anyway.
    await openFeedbackCard(lead);
    await prisma.followUp.update({ where: { id: f.id }, data: { status: "SENT", sentAt: new Date() } });
    return true;
  }

  if (f.kind === REQUESTED_CALL) {
    // The buyer asked for a call at night: call now, in the morning.
    const call = await startNoReplyCall(lead, "buyer_tap", now);
    if (call.outcome === "deferred" && call.until) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "PENDING", dueAt: call.until } });
      return false;
    }
    const status = call.outcome === "started" ? "SENT" : call.outcome === "not_configured" ? "LOGGED" : call.outcome === "not_callable" ? "SKIPPED" : "FAILED";
    await prisma.followUp.update({ where: { id: f.id }, data: { status, sentAt: new Date(), error: call.error ?? (call.outcome === "started" ? null : call.outcome) } });
    return true;
  }

  const result = await sendBuyerTemplate(lead, f.kind as TemplateKind);
  const status = sendStatus(result.outcome);
  await prisma.followUp.update({ where: { id: f.id }, data: { status, sentAt: new Date(), error: result.error ?? null } });
  return true;
}
