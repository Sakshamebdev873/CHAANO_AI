import type { FollowUp, Lead } from "../generated/prisma/client.js";
import { env } from "../env.js";
import { KippsError, kipps } from "../lib/kipps.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";

/**
 * Buyer-side WhatsApp templates (#10 visit confirmation + reminder, #11 warm nurture, #12 pre-call notice).
 * Sent now (confirmation, pre-call) or planned as a FollowUp row that the worker sends when due.
 * A template whose env name is unset is written to the lead's timeline instead, like the rep card.
 */

export type TemplateKind = "visit_confirmation" | "visit_reminder" | "warm_nurture" | "precall_notice";
type Planned = Extract<TemplateKind, "visit_reminder" | "warm_nurture">;

const templateName: Record<TemplateKind, () => string | undefined> = {
  visit_confirmation: () => env.KIPPS_VISIT_CONFIRM_TEMPLATE,
  visit_reminder: () => env.KIPPS_VISIT_REMINDER_TEMPLATE,
  warm_nurture: () => env.KIPPS_NURTURE_TEMPLATE,
  precall_notice: () => env.KIPPS_PRECALL_TEMPLATE,
};

const IST_OFFSET_MIN = 330;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A visit slot as the chat wrote it → a real time. Understands ISO ("2026-12-21T11:00+05:30") and
 * "Sat 21 Dec, 11am" / "21 December 11:30 AM" (read as IST). No year: the next such date from `now`.
 * Anything vaguer ("kal shaam", "weekend") gives null: the slot stays text only.
 */
export function parseVisitSlot(text: string | null | undefined, now = new Date()): Date | null {
  if (!text) return null;
  const t = text.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
    const ms = Date.parse(t.includes("T") || t.length <= 10 ? t : t.replace(" ", "T"));
    return Number.isFinite(ms) && new Date(ms).getUTCFullYear() >= 2026 ? new Date(ms) : null;
  }
  const date = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b(?:\s+(\d{4}))?/i.exec(t);
  if (!date || MONTHS.indexOf(date[2]!.slice(0, 3).toLowerCase()) < 0) return weekdaySlot(t, now);
  const day = Number(date[1]);
  const month = MONTHS.indexOf(date[2]!.slice(0, 3).toLowerCase());
  if (month < 0 || day < 1 || day > 31) return null;

  const time = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(t.slice(date.index + date[0].length)) ?? /\b(\d{1,2})[:.](\d{2})\b/.exec(t.slice(date.index + date[0].length));
  let hour = 11; // no time given: the demo's default visit hour
  let minute = 0;
  if (time) {
    hour = Number(time[1]);
    minute = time[2] ? Number(time[2]) : 0;
    const ampm = time[3]?.toLowerCase();
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return null;
  }

  const at = (year: number) => new Date(Date.UTC(year, month, day, hour, minute) - IST_OFFSET_MIN * 60_000);
  if (date[3]) return at(Number(date[3]));
  const thisYear = at(now.getUTCFullYear());
  // "21 Dec" said on 14 Dec is this year; "5 Jan" said on 14 Dec is next year. A day in the past by more than a day rolls over.
  return thisYear.getTime() < now.getTime() - 86_400_000 ? at(now.getUTCFullYear() + 1) : thisYear;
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

/** "Saturday 4pm", "Sun 11am": the next such day (today if that time is still ahead), IST. */
function weekdaySlot(text: string, now: Date): Date | null {
  const wd = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(text);
  if (!wd) return null;
  const time = timeOf(text);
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
const timeText = (d: Date) => istTime.format(d).toUpperCase();

const bhkText = (bhk: string | null) => (!bhk ? null : /bhk/i.test(bhk) ? bhk.replace(/\s*bhk/i, " BHK").trim() : `${bhk} BHK`);

/** Body parameters in the order the approved templates number them ({{1}}, {{2}}, ...). */
export function templateParams(kind: TemplateKind, lead: Pick<Lead, "firstName" | "visitSlot" | "visitSlotText" | "bhk">): string[] {
  const name = lead.firstName?.trim() || "ji";
  switch (kind) {
    case "visit_confirmation":
      return [env.PROJECT_NAME, lead.visitSlotText ?? "", env.PROJECT_ADDRESS, env.PROJECT_RERA];
    case "visit_reminder":
      return [lead.visitSlot ? timeText(lead.visitSlot) : (lead.visitSlotText ?? ""), env.PROJECT_NAME, env.PROJECT_ADDRESS, env.PROJECT_MAP_URL];
    case "warm_nurture":
      return [name, bhkText(lead.bhk) ?? env.PROJECT_NAME, env.PROJECT_PAYMENT_PLAN, env.PROJECT_POSSESSION, env.PROJECT_RERA];
    case "precall_notice":
      return [name, env.PROJECT_NAME];
  }
}

/** When a planned follow-up is due, or null when it should not be planned at all. */
export function followUpDue(kind: Planned, lead: Pick<Lead, "visitSlot">, now = new Date()): Date | null {
  if (env.FOLLOWUP_DEMO_MINUTES) return new Date(now.getTime() + env.FOLLOWUP_DEMO_MINUTES * 60_000);
  if (kind === "warm_nurture") return new Date(now.getTime() + env.NURTURE_DELAY_HOURS * 3_600_000);
  if (!lead.visitSlot || lead.visitSlot.getTime() <= now.getTime()) return null;
  const due = lead.visitSlot.getTime() - env.VISIT_REMINDER_HOURS * 3_600_000;
  return new Date(Math.max(due, now.getTime()));
}

export type SendOutcome = "sent" | "logged" | "failed";

/** Send one buyer template now. Every outcome lands on the lead's timeline as template.<outcome>. */
export async function sendBuyerTemplate(lead: Lead, kind: TemplateKind): Promise<{ outcome: SendOutcome; error?: string }> {
  const name = templateName[kind]();
  const params = templateParams(kind, lead);
  if (!name || !env.KIPPS_WHATSAPP_AGENT_ID || !kipps.isConfigured()) {
    await prisma.event.create({ data: { leadId: lead.id, type: "template.logged", payload: { kind, params, reason: "template_not_configured" } } });
    return { outcome: "logged" };
  }
  try {
    const { messageId } = await kipps.sendTemplate({ to: lead.phone, templateName: name, bodyParams: params });
    // Accepted by Meta, not yet delivered: the worker's delivery check adds template.delivered / .undelivered.
    await prisma.event.create({ data: { leadId: lead.id, type: "template.sent", payload: { kind, template: name, params, messageId, sentTo: lead.phone } } });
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

/** Plan (or re-plan) a follow-up. A new visit slot moves a reminder that has not gone out yet. */
async function plan(lead: Lead, kind: Planned, now: Date): Promise<FollowUp | null> {
  const dueAt = followUpDue(kind, lead, now);
  if (!dueAt) {
    await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind, reason: "visit_time_unknown_or_past", slot: lead.visitSlotText } } });
    return null;
  }
  const existing = await prisma.followUp.findUnique({ where: { leadId_kind: { leadId: lead.id, kind } } });
  // Being sent right now: leave it. Already sent or skipped: a reminder for a moved visit goes out again, a nurture never does.
  if (existing && (existing.status === "SENDING" || (existing.status !== "PENDING" && kind !== "visit_reminder"))) return existing;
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
  const newSlot = Boolean(after.visitSlotText) && after.visitSlotText !== before.visitSlotText;
  if (newSlot) {
    await sendBuyerTemplate(after, "visit_confirmation");
    await plan(after, "visit_reminder", now);
  }
  if (after.tier === "WARM" && before.tier !== "WARM") await plan(after, "warm_nurture", now);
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

    const { lead } = f;
    const stale =
      lead.stage === "OPTOUT" || lead.stage === "JUNK"
        ? "lead_closed"
        : f.kind === "warm_nurture" && lead.tier !== "WARM"
          ? "no_longer_warm"
          : f.kind === "visit_reminder" && !lead.visitSlotText
            ? "no_visit"
            : null;
    if (stale) {
      await prisma.followUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: stale } });
      await prisma.event.create({ data: { leadId: lead.id, type: "followup.skipped", payload: { kind: f.kind, reason: stale } } });
      continue;
    }

    const result = await sendBuyerTemplate(lead, f.kind as TemplateKind);
    const status = result.outcome === "sent" ? "SENT" : result.outcome === "logged" ? "LOGGED" : "FAILED";
    await prisma.followUp.update({ where: { id: f.id }, data: { status, sentAt: new Date(), error: result.error ?? null } });
    sent++;
  }
  return sent;
}
