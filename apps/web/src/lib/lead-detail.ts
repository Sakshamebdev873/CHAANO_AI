/** A lead as /api/leads/:id returns it, and how its timeline reads. Shared by the lead page and the call queue. */

export interface Signal {
  key: string;
  label: string;
  points: number;
  max: number;
  why: string;
}

export interface LeadDetail {
  id: string;
  phone: string;
  firstName: string | null;
  project: string | null;
  location: string | null;
  budget: string | null;
  bhk: string | null;
  timelineMonths: number | null;
  loanStatus: string | null;
  purpose: string | null;
  decisionMaker: string | null;
  visitSlotText: string | null;
  stage: string;
  tier: string | null;
  leadScore: number | null;
  whyHot: string | null;
  junkReason: string | null;
  enquiryCount: number;
  sources: string[];
  consentSource: string | null;
  isSimulated: boolean;
  kippsSyncedAt: string | null;
  createdAt: string;
  firstContactAt: string | null;
  lastInboundAt: string | null;
  visitAttendedAt: string | null;
  visitFeedback: string | null;
  objection: string | null;
  followUpOptIn: boolean | null;
  monthlyIncome: number | null;
  existingEmi: number | null;
  savingsInr: number | null;
  affordability: string | null;
  downPaymentGapInr: number | null;
  consents: { id: string; kind: string; source: string; at: string }[];
  qualifications: { id: string; source: string; score: number | null; tier: string | null; summary: string | null; fields: { signals?: Signal[] }; createdAt: string }[];
  escalations: { id: string; status: string; dueAt: string; ackedAt: string | null; rep: { name: string; isBackup: boolean } }[];
  events: { id: string; type: string; payload: Record<string, unknown>; createdAt: string }[];
}

/** The Rep Coach sheet, as the API saves it on the timeline (`coach.prepared`). */
export interface Coach {
  opener: string;
  wants: string[];
  blockers: { point: string; say: string }[];
  ask: string[];
  avoid: string[];
  source: "llm" | "rules";
  chatMessages: number;
}

/** The newest sheet, or null when the rep has not asked for one yet. */
export function lastCoach(events: LeadDetail["events"]): { coach: Coach; at: string } | null {
  const e = events.filter((x) => x.type === "coach.prepared").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return e ? { coach: e.payload as unknown as Coach, at: e.createdAt } : null;
}

export const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** What each audit event means, in a line. The timeline is the "agent trace" in the demo. */
export const EVENT_TEXT: Record<string, string> = {
  "lead.created": "Lead created",
  "lead.merged": "Same number again: merged",
  "lead.junk": "Junk at intake",
  "lead.optout": "Buyer said STOP on WhatsApp: no more messages",
  "kipps.upsert": "Saved to Kipps Contacts",
  "kipps.upsert.failed": "Kipps contact save failed",
  "kipps.workflow": "Sent into the Kipps Triage workflow",
  "kipps.workflow.failed": "Kipps workflow push failed",
  "kipps.skipped": "Not sent to Kipps",
  "qual.saved": "WhatsApp agent saved the answers",
  "qual.open_question": "Buyer asked something the agent couldn't answer: noted for the expert",
  "escalation.opened": "Card for the rep, timer started",
  "human.handoff": "Agent handed the chat to a person",
  "escalation.no_rep": "Hot, but no rep is set up",
  "escalation.acked": "Rep called the buyer",
  "escalation.timeout": "Rep did not confirm in time",
  "escalation.backup": "Sent to the backup rep",
  "card.logged": "Rep card ready (WhatsApp not connected yet)",
  "card.sent": "Rep card sent on WhatsApp",
  "card.failed": "Rep card failed to send",
  "card.delivered": "Rep card reached the rep's phone",
  "card.undelivered": "Rep card did not reach the rep",
  "template.sent": "WhatsApp message sent to the buyer",
  "template.logged": "Buyer message ready (template not connected yet)",
  "template.failed": "Buyer message failed to send",
  "template.skipped": "Buyer message not sent (buyer opted out)",
  "template.delivered": "Buyer message reached the phone",
  "template.undelivered": "Buyer message did not reach the phone",
  "followup.planned": "Follow-up planned",
  "followup.skipped": "Follow-up skipped",
  "call.started": "Voice call started",
  "call.logged": "Voice call ready (voicebot not connected yet)",
  "call.failed": "Voice call failed",
  "family.link_offered": "Family link given to the buyer to forward",
  "family.opened": "Family opened the project page",
  "family.visit_booked": "Family picked a visit slot",
  "family.joined": "Family will join the visit",
  "family.question": "Family asked on the project page",
  "buyer.tap": "Buyer tapped a button",
  "buyer.email": "Buyer gave an email for the calendar invite",
  "tap.logged": "Buyer tap noted",
  "call.offered": "Asked the buyer if they want a call",
  "call.declined": "Buyer said WhatsApp is fine, no call",
  "call.deferred": "Call held until 9 am",
  "followup.deferred": "Follow-up held until 9 am",
  "visit.attended": "Buyer arrived at the site (tapped \"Pahunch gaya\")",
  "visit.confirmed": "Buyer confirmed they are coming",
  "visit.no_show": "Buyer did not turn up for the visit",
  "visit.reschedule_requested": "Buyer wants a new visit time",
  "visit.feedback": "Buyer said how the visit went",
  "visit.feedback_card": "Post-visit card for the rep",
  "visit.objection": "What the buyer did not like",
  "visit.from_chat": "Visit saved from the chat (the agent confirmed it but did not save it)",
  "arrived.sent": "Rep told the buyer has arrived",
  "arrived.logged": "Arrival note for the rep ready (template not connected yet)",
  "arrived.failed": "Arrival note to the rep failed",
  "coach.prepared": "Call coach prepared for the rep",
  "consent.whatsapp_optin": "Consent: WhatsApp opt-in",
  "consent.updates_optin": "Consent: wants updates after 7 days",
  "consent.updates_optout": "Consent: no updates, please",
  "consent.optout": "Consent: STOP, no more messages",
  "consent.call_request": "Consent: buyer asked for a call",
};

export const CONSENT_TEXT: Record<string, string> = {
  whatsapp_optin: "WhatsApp opt-in",
  updates_optin: "Updates: yes",
  updates_optout: "Updates: no",
  optout: "STOP",
  optin_again: "Opted in again",
  call_request: "Asked for a call",
};

export const FEEDBACK_TEXT: Record<string, string> = { good: "Bahut achhi", ok: "Theek thi", bad: "Pasand nahi aayi" };

export function eventDetail(e: LeadDetail["events"][number]): string {
  const p = e.payload;
  if (e.type === "qual.saved") return `${p.source === "FAMILY_PAGE" ? "from the family page · " : ""}${p.tier} · score ${p.score}${p.kippsTier ? ` · Kipps said ${p.kippsTier}` : ""}`;
  if (e.type === "qual.open_question") return `${p.source === "FAMILY_PAGE" ? "from the family · " : ""}${String(p.question ?? "")}`;
  if (e.type === "family.question") return `${String(p.question ?? "")} · ${p.answer ? "answered from project facts" : "team to confirm"}`;
  if (e.type === "family.opened") return Number(p.count) > 1 ? `opened ${Number(p.count)} times` : "";
  if ((e.type === "family.visit_booked" || e.type === "family.joined") && p.slot) return String(p.slot);
  if (e.type === "lead.merged") return `enquiry #${p.enquiryCount} from ${(p.sources as string[] | undefined)?.join(", ")}`;
  if (e.type === "kipps.skipped") return String(p.reason ?? "");
  if (e.type === "followup.planned") return `${String(p.kind).replace(/_/g, " ")} · ${when.format(new Date(String(p.dueAt)))}`;
  if (e.type === "followup.skipped") return `${String(p.kind).replace(/_/g, " ")} · ${String(p.reason ?? "")}`;
  if (e.type === "template.undelivered" && p.message) return `${String(p.kind ?? "").replace(/_/g, " ")} · ${String(p.message)}`;
  if (e.type === "template.logged" && p.reason === "daily_cap") return `${String(p.kind ?? "").replace(/_/g, " ")} · held back, ${String(p.cap)} sent in the last 24 h`;
  if (e.type.startsWith("template.") && p.kind && !p.message) return String(p.kind).replace(/_/g, " ");
  if (e.type === "card.undelivered" && p.message) return String(p.message);
  if (e.type.startsWith("escalation.") && p.rep) return String(p.rep);
  if (e.type === "human.handoff") return [String(p.reason ?? "").replace(/_/g, " "), p.note].filter(Boolean).map(String).join(" · ");
  if (e.type === "buyer.tap") return String(p.tap ?? "").replace(/_/g, " ");
  if (e.type === "visit.feedback") return FEEDBACK_TEXT[String(p.feedback)] ?? String(p.feedback ?? "");
  if (e.type === "visit.from_chat") return [p.slot, p.was && `was ${p.was}`].filter(Boolean).join(", ");
  if (e.type === "visit.objection") return String(p.objection ?? "");
  if (e.type === "call.offered") return p.via === "rep_no_ack" ? "no rep called in time" : "buyer did not reply";
  if (e.type.startsWith("consent.") && p.source) return String(p.source).replace(/_/g, " ");
  if (e.type === "arrived.sent" || e.type === "arrived.logged") return String(p.rep ?? "");
  if (e.type === "call.started" || e.type === "call.logged") {
    const why =
      p.via === "buyer_tap" ? "buyer tapped \"Haan, call karo\"" : p.via === "chat_request" ? "buyer asked in the chat" : p.via === "rep_no_ack" ? "no rep called in time" : p.via === "no_reply_timer" ? "buyer did not reply" : p.via;
    return [why, p.demoTo ? `demo: rang ${String(p.demoTo)}` : null].filter(Boolean).map(String).join(" · ");
  }
  if (e.type === "call.failed") return [p.body ?? p.message, p.via].filter(Boolean).map(String).join(" · ");
  if (e.type.endsWith(".failed") && p.message) return String(p.message);
  return "";
}

/**
 * Questions the WhatsApp agent couldn't answer from the knowledge base ("photos bhejo", "kaunsa floor khali hai"),
 * newest first. The expert answers them on the call; the chat went on without a handoff.
 */
export function openQuestions(events: LeadDetail["events"]): { id: string; question: string; at: string }[] {
  return events
    .filter((e) => e.type === "qual.open_question" && typeof e.payload?.question === "string" && e.payload.question.trim())
    .map((e) => ({ id: e.id, question: String(e.payload.question).trim(), at: e.createdAt }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
