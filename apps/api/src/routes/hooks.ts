import { normalizePhone, qualificationPayloadSchema } from "@chhaano/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { serialize, track } from "../lib/background.js";
import { prisma } from "../lib/prisma.js";
import { requireHookSecret } from "../middleware/auth.js";
import { ackByPhones, handOffToHuman, handoffReason } from "../services/escalationService.js";
import { offerFamilyLink } from "../services/familyService.js";
import { latestBuyerEmail } from "../services/buyerTapWatch.js";
import { agentDateHints, callHeldUntil, callOnRequest, istParts } from "../services/followUpService.js";
import { recentHandoff } from "../services/handoffWatch.js";
import { refreshKippsContact } from "../services/kippsSync.js";
import { findOrCreateLead, saveQualification } from "../services/qualificationService.js";
import { reopenIfRestarted } from "../services/tapHandlers.js";

export const hooksRouter = Router();

// Kipps calls these from its own servers; 120/min leaves room for a 500-lead campaign burst.
hooksRouter.use("/hooks/kipps", rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));
hooksRouter.use("/hooks/kipps", requireHookSecret);

/**
 * Latency probe for the P1-10 test: a Kipps API Function calls this and must get
 * an answer within 5 sec. No DB work on purpose.
 */
hooksRouter.post("/hooks/kipps/ping", (req, res) => {
  res.json({ ok: true, receivedAt: new Date().toISOString(), echo: req.body ?? null });
});

/**
 * The WhatsApp agent's `save_qualification` API Function (#6). Kipps waits ~5 sec for an answer,
 * and the agent reads the reply, so it gets back the tier and a short line it can act on.
 */
hooksRouter.post("/hooks/kipps/qualification", async (req, res) => {
  const parsed = qualificationPayloadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await prisma.event.create({ data: { type: "qual.rejected", payload: { body: req.body ?? null, issue: parsed.error.issues[0]?.message ?? "invalid" } } });
    res.status(400).json({ ok: false, error: "validation", message: parsed.error.issues[0]?.message });
    return;
  }
  await reopenIfRestarted(parsed.data.phone);
  const saved = await saveQualification(parsed.data, req.body);
  if ("error" in saved) {
    res.status(422).json({ ok: false, error: saved.error });
    return;
  }
  track(saved.persisted, "save_qualification");
  const { result } = saved;
  // "Mujhe call karo": the AI calls, after the save is written (consent logged first; night = 9 am).
  let call: string | undefined;
  if (parsed.data.call_request && result.tier !== "JUNK" && result.stage !== "OPTOUT") {
    const held = callHeldUntil();
    call = held ? "call after 9 AM" : "calling now";
    const leadId = result.leadId;
    track(
      saved.persisted.then(async () => {
        const lead = await prisma.lead.findUnique({ where: { id: leadId } });
        if (lead) await callOnRequest(lead, "chat_request");
      }),
      "call_request",
    );
  }
  // The model does not know today's date and gets the calendar format wrong: hand it both, ready to use.
  // The saved slot, not the words in this payload: "Saturday 4pm" sent again after the visit would read as next week.
  const { date: oldDate, time: oldTime } = result.movedFrom ? istParts(result.movedFrom) : { date: undefined, time: undefined };
  const dates = { ...agentDateHints(result.visitAt && result.visitAt > new Date() ? result.visitAt.toISOString() : result.newBooking ? parsed.data.visit_slot : null), ...(oldDate ? { old_visit_date: oldDate, old_visit_time: oldTime } : {}) };
  const more = { badSlot: result.badSlot, visitBooked: result.visitBooked, sameSlot: !result.newBooking, wasHot: result.wasHot, objection: Boolean(parsed.data.objection), laterCall: /^call\b/i.test(parsed.data.open_question ?? ""), email: result.newBooking ? await latestBuyerEmail(result.leadId).catch(() => undefined) : undefined };
  // "Wife se puchna padega": hand Riya the family link and the exact message to forward (once per lead).
  const family = await offerFamilyLink(result.leadId, {
    decisionMakerText: parsed.data.decision_maker,
    visitSlot: result.badSlot ? undefined : parsed.data.visit_slot,
    tier: result.tier,
    stage: result.stage,
  }).catch(() => undefined);
  res.json({
    ok: true,
    tier: result.tier,
    score: result.score,
    stage: result.stage,
    ...dates,
    ...(family ? { family_link: family.url } : {}),
    ...(result.openQuestion ? { open_question: result.openQuestion } : {}),
    ...(call ? { call } : {}),
    ...(result.loanCheck ? { loan_check: result.loanCheck } : {}),
    ...(result.costSheet ? { cost_sheet: result.costSheet } : {}),
    next: result.stage === "OPTOUT" && result.tier !== "JUNK" ? STOPPED_EARLIER : nextStep(result.tier, dates, family?.message, result.openQuestion, call, result.loanCheck, result.costSheet, more),
  });
});

/**
 * What the agent should do next, as plain steps. Tool calls are named with their exact values, because the
 * agent tends to say "invite bhej diya" without calling the function at all.
 */
/** They said STOP once and are writing again: no rep is told, so no call or visit may be promised until they write START. */
export const STOPPED_EARLIER =
  'this buyer said STOP earlier, so nothing is booked and no expert will call. Never say a call or a visit is booked. Answer their question (CALL the knowledge base function for any project fact). If they want a visit or a call, say "Aapne pehle messages band karwaye the. Dobara shuru karne ke liye bas START likh dijiye." After they write START, call save_qualification again with all their answers.';

/** Kipps' calendar takes one booking an hour; a site can have many visitors. On 18 Dec Riya turned a confirmed buyer away over it. */
const CALENDAR_BUSY = 'If the calendar says the slot is busy or booked, the visit is STILL confirmed: never ask for another time, say "Visit pakka hai, par calendar invite abhi nahi bhej payi."';

export function nextStep(
  tier: string,
  dates: { visit_date?: string; visit_time?: string; old_visit_date?: string; old_visit_time?: string },
  familyMessage?: string,
  openQuestion?: "noted" | "already_noted",
  call?: string,
  loanCheckLine?: string,
  costSheetLine?: string,
  more: { badSlot?: "past" | "closed"; visitBooked?: boolean; wasHot?: boolean; objection?: boolean; laterCall?: boolean; sameSlot?: boolean; email?: string } = {},
): string {
  if (tier === "JUNK") return "junk: thank them politely and close the chat";
  const steps: string[] = [];
  if (costSheetLine) steps.push(`Send the buyer this cost sheet word for word: ${JSON.stringify(costSheetLine)}`);
  else steps.push("If the buyer asks the price or total cost, set wants_cost_sheet=true (with bhk) in save_qualification.");
  if (loanCheckLine) steps.push(`Tell the buyer the loan_check text word for word: ${JSON.stringify(loanCheckLine)}`);
  else steps.push("Loan amount, income, EMI or savings mentioned: call save_qualification with them every time. Never estimate a loan yourself.");
  if (call === "calling now") steps.push('call requested: say "Ji, hamari AI assistant abhi aapko call karegi."');
  else if (call) steps.push('call requested at night: say "Ji, hamari AI assistant kal subah 9 baje ke baad aapko call karegi."');
  else steps.push("If the buyer asks for a call now, set call_request=true in save_qualification. For a call at a later time, send open_question instead.");
  // A question the knowledge base can't answer is noted for the expert, not handed off: the chat goes on.
  if (openQuestion && more.laterCall) {
    steps.push('call time noted for the expert: say "Theek hai, hamare expert ko aapka time bata diya hai." Nothing more about it, and no handoff.');
  } else if (openQuestion) {
    steps.push(
      'open question noted for the expert: say "Yeh main hamare expert se confirm karwa ke bataati hoon." Do NOT hand off and do NOT call notify_handoff or assign_to_human_agent for this. Then go on with the next qualification question.',
    );
  }
  if (more.objection) {
    // They have just said what they did not like: a cheerful "Bahut badhiya!" here reads as not listening.
    steps.push('visit feedback noted: say "Shukriya batane ke liye. Main yeh hamare expert ko bata rahi hoon, woh aapse is par baat karenge." Nothing else: no cheerful line, no other project, no visit slot.');
    return steps.join(" ");
  }
  if (more.badSlot) {
    steps.push(
      `visit NOT booked: ${more.badSlot === "past" ? "that day or time has already passed, or there is no such date" : "the site is closed at that time"}. Never say it is booked or noted. Ask for another time: Saturday or Sunday 11 am, 12:30 pm, 4 pm or 5:30 pm, or a weekday from 11 am to 6 pm. Then call save_qualification with the new visit_slot.${more.visitBooked ? " Their earlier visit stays booked until then." : ""}`,
    );
    return steps.join(" ");
  }
  // Once: a HOT buyer asking about the loan later must not hear the same promise after every answer.
  if (tier === "HOT" && !more.wasHot) steps.push('hot: say "Bahut badhiya! Hamare property expert 15 minute ke andar aapko call karenge."');
  if (familyMessage) {
    steps.push(`family decides too: send the buyer exactly this message, word for word, with the link, then wait for their reply: ${JSON.stringify(familyMessage)}`);
    return steps.join(" ");
  }
  if (dates.visit_date && dates.visit_time && !more.sameSlot) {
    if (dates.old_visit_date && more.email) {
      steps.push(
        `visit moved: say "Slot note kar liya". Their email is ${more.email} (no other address), do not ask again. CALL reschedule_appointment_google_Calendar with original_date=${dates.old_visit_date}, original_time=${dates.old_visit_time}, new_date=${dates.visit_date}, new_time=${dates.visit_time}, email=${more.email}. Do NOT call book_appointment_google_Calendar unless the reschedule fails. Say "Invite bhej diya" only after one of them succeeds.`,
        CALENDAR_BUSY,
      );
      return steps.join(" ");
    }
    steps.push(
      `visit saved for ${dates.visit_date} ${dates.visit_time} IST: say "Slot note kar liya", ${more.email ? `their email is ${more.email}, do not ask again: book the calendar invite now.` : "then ask for their email for the calendar invite. Do not use an email from an older chat."}`,
      `When they give an email, CALL book_appointment_google_Calendar with date=${dates.visit_date}, time=${dates.visit_time}, name, email, phone_number = last 10 digits of their number. Say "Invite bhej diya" only if that call succeeded.`,
      CALENDAR_BUSY,
    );
  } else if (more.visitBooked) {
    if (dates.visit_date) steps.push(`visit is at ${dates.visit_date} ${dates.visit_time} IST. If this message has their email, CALL book_appointment_google_Calendar with that date and time now; say "Invite bhej diya" only after it succeeds.`, CALENDAR_BUSY);
    steps.push("their visit is already booked: do not ask for a slot again. Answer their question (CALL the knowledge base function for any project fact).");
  } else if (tier === "HOT") {
    steps.push("ask which weekend visit slot suits them");
  } else {
    steps.push("continue: answer questions (CALL the knowledge base function for any project fact), offer a visit slot");
  }
  return steps.join(" ");
}

const handoffSchema = z.object({
  phone: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  reason: z.string().trim().max(200).optional(),
  note: z.string().trim().max(300).optional(),
});

/**
 * The agent's `notify_handoff` API Function (named `handoff` until 16 Dec): called right before Kipps' "Assign to Human Agent" when the buyer
 * asks for a person, is upset, or wants to negotiate. Answers at once; the rep card goes out after.
 * Kipps often does not make this call, so the worker also spots Riya's handoff line (handoffWatch.ts);
 * whichever comes first does the handoff, the other sees it is done.
 */
hooksRouter.post("/hooks/kipps/handoff", async (req, res) => {
  const parsed = handoffSchema.safeParse(req.body ?? {});
  const phone = parsed.success ? normalizePhone(parsed.data.phone) : undefined;
  if (!parsed.success || !phone?.ok) {
    res.status(422).json({ ok: false, error: "invalid_phone" });
    return;
  }
  const reason = handoffReason(parsed.data.reason);
  const note = parsed.data.note || (parsed.data.reason && parsed.data.reason !== reason ? parsed.data.reason : undefined);
  const e164 = phone.e164;
  const work = serialize(e164, async () => {
    const { lead } = await findOrCreateLead(e164, {}, "handoff");
    // The worker may have picked this handoff up from Riya's line already.
    if (await recentHandoff(lead.id)) return;
    await handOffToHuman(lead.id, reason, note);
    // Tag the Kipps contact ourselves: the agent's own tag_human_handoff call is not reliable.
    refreshKippsContact(lead.id, ["human-handoff"]);
  });
  track(work, "handoff");
  res.json({ ok: true, reason, next: "tell the buyer a property expert will reply in this chat soon, then stop replying" });
});

const repAckSchema = z.object({
  rep_phone: z.union([z.string(), z.number()]).transform(String),
  lead_phone: z.union([z.string(), z.number()]).transform(String).optional(),
});

/**
 * The rep tapped "Call kar liya ✅" on the hot card. The reply reaches the Kipps WhatsApp agent,
 * whose `rep_ack` API Function posts the rep's number (and the lead's, when the button carries it).
 */
hooksRouter.post("/hooks/kipps/rep-ack", async (req, res) => {
  const body = repAckSchema.parse(req.body ?? {});
  const rep = normalizePhone(body.rep_phone);
  const lead = body.lead_phone ? normalizePhone(body.lead_phone) : undefined;
  // "which buyer?" is answered with the last digits the rep was shown, e.g. "3746".
  const digits = (body.lead_phone ?? "").replace(/\D/g, "");
  const leadPhone = lead?.ok ? lead.e164 : digits.length >= 4 ? digits : undefined;
  if (!rep.ok) {
    res.status(422).json({ ok: false, error: "invalid_phone" });
    return;
  }
  const result = await ackByPhones(rep.e164, leadPhone);
  if (!result.ok && result.error === "which_lead") {
    const list = result.leads.map((l) => `${l.name} (…${l.phoneEnd})`).join(", ");
    res.status(409).json({
      ok: false,
      error: "which_lead",
      leads: result.leads,
      next: `ask the rep which buyer they called: ${list}. Then call rep_ack again with that buyer's last 4 digits as lead_phone.`,
    });
    return;
  }
  if (!result.ok) {
    res.status(404).json({ ok: false, error: "no_open_escalation" });
    return;
  }
  res.json(result);
});
