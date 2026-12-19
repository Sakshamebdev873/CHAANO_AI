# Chhaano next-level features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Chhaano from "visit booked" to "visit attended → booking", with proof and consent, before the Kipps hackathon deadline (**23 Dec 2026, 11:59 PM IST; submit by the evening**).

**Architecture:** Everything reuses three existing patterns. (1) Timers are `FollowUp` rows the worker sends when due (`followUpService.ts`). (2) Button taps are read from `kipps.recentChats()` by a watcher, like `repAckWatch.ts`, because Kipps does not reliably run agent functions. (3) New answers arrive as new fields in the `save_qualification` payload (`packages/shared/src/qualification.ts`), and the hook reply tells Riya what to say next (`routes/hooks.ts`).

**Tech Stack:** Express + TypeScript + Prisma (Postgres on Neon), Next.js dashboard, vitest, Kipps.AI WhatsApp agent + voicebot, Meta WhatsApp templates.

**Spec:** the decisions below (17 Dec 2026 session) plus `C:\Coding\Project\Kipps\reports\India real estate sales pain points.md` (why each feature exists). Executors read both.

## Decisions (what the user approved on 17 Dec)

| # | Feature | Pain it answers |
|---|---|---|
| A | AI call **only when the buyer asks** (button or chat), call opens with "main AI assistant hoon" | TRAI: undeclared AI/robo calls count as spam |
| B | Visit day: buyer gets "Pahunch gaya / Reschedule karna hai" buttons. **No QR check-in** (user rejected it) | No-shows, no proof of attendance |
| C | Post-visit "Kaisa laga?" → objection saved → rep gets a card | Follow-up dies after the visit |
| D | Loan Mitra: income + EMIs + savings → loan estimate, EMI, down-payment gap | 41% of first-time buyers can't fund the down payment |
| E | 7-day follow-up clock + "updates chahiye?" opt-in | TRAI: promo follow-up on an enquiry only for 7 days |
| F | 30-second rep brief on every rep message | Rep calls blind |
| G | Funnel dashboard: visits booked → attended → no-show → feedback, speed to lead | No independent funnel data exists; show our own |
| H | Sach Sheet (all-in cost) + trust line (RERA, possession) | Hidden costs, distrust |
| I | CP Shield: timestamped proof pack per lead + consent log | "Who brought the buyer" disputes, DPDP consent records |

Not in scope: QR check-in, multi-project inventory, UPI token payments, regional languages beyond Hinglish/Hindi, dormant-lead revival.

## Global Constraints

- Meta template parameters: **no newline, no tab, no run of 4+ spaces**, at most 900 characters. Join parts with ` · `.
- A template body may not start or end with a variable; button text has no emoji.
- Every template's env var unset = the send is written to the timeline as `template.logged`, never an error (existing pattern in `sendBuyerTemplate`).
- After Task 4, nothing calls a buyer unless `via` is `"buyer_tap"`, `"chat_request"` or `"demo"`.
- Riya's handoff line ("…property expert ko jod rahi hoon…") must not be reworded in any prompt.
- DB tests (`DB_TESTS=1`) run **only on PGlite**, never on the Neon dev DB (it wipes lead and user tables). See memory `chhaano-dev-db-and-tests`.
- Do not read or edit `apps/api/.env`; list new env vars for the user to add.
- Copy for buyers is Hinglish in Latin script; the voice agent speaks Hindi in Devanagari (existing).
- Commit after every task: `feat(phase-10): …` / `fix(phase-10): …`. Do not push until Task 13 and the user says so.
- Every new event type is written with `prisma.event.create({ data: { leadId, type, payload } })` so the lead timeline shows it.

## Review Focus

1. **The same tap read twice** (watcher runs every 30 s and Kipps returns the last ~10 messages; also after a restart) → handled exactly once. Test in Task 2.
2. **A tap from a number that is not a lead** (a rep, a stranger, a simulated lead) → ignored, nothing sent. Test in Task 2.
3. **Visit rescheduled after visit_day / visit_check / visit_feedback were planned** → all three move to the new slot; none fires for the old time. Test in Task 5.
4. **A visit slot that is text only** ("Saturday shaam", no parseable time) → no visit-day rows, a `followup.skipped` event, no crash. Test in Task 5.
5. **Partial or nonsense loan answers** ("pata nahi", only income, bare "90") → no loan check or a correct one; bare "90" income = ₹90,000/month, never ₹90 lakh. Test in Task 6.

---

## File Structure

| File | Status | Responsibility |
|---|---|---|
| `apps/api/prisma/schema.prisma` + one migration | Modify | New Lead columns, `ConsentRecord` model |
| `apps/api/src/env.ts` | Modify | New template names and timers |
| `packages/shared/src/buyerTap.ts` (+ test) | Create | Button/typed reply → `BuyerTap` |
| `packages/shared/src/repBrief.ts` (+ test) | Create | One-line rep brief |
| `packages/shared/src/loan.ts` (+ test) | Create | Loan Mitra maths |
| `packages/shared/src/cost.ts` (+ test) | Create | Units, Sach Sheet, trust line |
| `packages/shared/src/objection.ts` (+ test) | Create | Objection text → category |
| `packages/shared/src/qualification.ts` | Modify | New payload fields |
| `packages/shared/src/index.ts` | Modify | Export the new modules |
| `apps/api/src/services/consentService.ts` (+ test) | Create | Consent log writes |
| `apps/api/src/services/buyerTapWatch.ts` (+ test) | Create | Read taps from chats, dedupe, dispatch |
| `apps/api/src/services/tapHandlers.ts` (+ test) | Create | What each tap does |
| `apps/api/src/services/followUpService.ts` | Modify | New template kinds, visit sequence, call offer, 7-day clock |
| `apps/api/src/services/escalationService.ts` | Modify | Card uses rep brief; no-ack offers a call instead of calling |
| `apps/api/src/services/qualificationService.ts` | Modify | Save new fields, loan check, firstContactAt/lastInboundAt |
| `apps/api/src/routes/hooks.ts` | Modify | Reply carries `loan_check`, `cost_sheet`, `call` |
| `apps/api/src/routes/stats.ts` | Modify | Visit funnel, speed to lead |
| `apps/api/src/services/proofService.ts` (+ test) | Create | CP Shield proof pack |
| `apps/api/src/routes/leads.ts` | Modify | `GET /api/leads/:id/proof` |
| `apps/api/src/worker.ts` | Modify | Run `detectBuyerTaps` each tick |
| `apps/web/src/components/overview-board.tsx` | Modify | Visit funnel + speed-to-lead cards |
| `apps/web/src/app/(app)/dashboard/leads/[id]/page.tsx` | Modify | Loan, visit, consent, proof link |
| `apps/web/src/app/(app)/dashboard/leads/[id]/proof/page.tsx` | Create | Printable proof pack |

---

### Task 0 (YOU, tonight 17 Dec): submit the Meta templates

Meta approval is the slowest step. Submit in Kipps → WhatsApp agent → Templates → "+ Create Template", language English (US), same as the existing ones. Tick the policy box yourself.

| Name | Category | Body | Buttons (quick reply) | Params |
|---|---|---|---|---|
| `call_offer` | UTILITY (Meta may move it to MARKETING; fine) | Namaste {{1}}, aapne {{2}} ke baare mein poochha tha. Kya hum aapko ek chhota call karein? Call hamari AI assistant Riya karegi. Band karne ke liye STOP likhein. | Haan, call karo · WhatsApp pe hi theek | name, project |
| `visit_day` | UTILITY | Namaste {{1}}, aaj {{2}} baje {{3}} par aapki site visit hai. Address: {{4}}. Pahunch kar neeche button dabaiye, taaki hamare expert aapse turant mil sakein. | Pahunch gaya · Reschedule karna hai | name, time, project, address |
| `visit_missed` | UTILITY | Namaste {{1}}, aaj ki {{2}} site visit ho nahi payi. Koi baat nahi, naya time chunne ke liye neeche button dabaiye. | Reschedule karna hai | name, project |
| `visit_feedback` | UTILITY | Namaste {{1}}, {{2}} ki site visit ke liye dhanyavaad. Aapko project kaisa laga? | Bahut achhi · Theek thi · Pasand nahi aayi | name, project |
| `updates_optin` | MARKETING | Namaste {{1}}, kya aap {{2}} ke naye offers aur updates WhatsApp par paate rehna chahenge? Band karne ke liye STOP likhein. | Haan, bhejte raho · Nahi, abhi nahi | name, project |
| `buyer_arrived` (to the rep) | UTILITY | Buyer {{1}} site par pahunch gaye hain, visit {{2}}. Brief: {{3}}. Kripya unse abhi milein. | none | name + last 4 digits, time, brief |

- [ ] Submit all six. Then check status with `apps/api/src/scripts/_tpl-status.ts` (untracked helper) or the Kipps Templates tab.
- [ ] Add to `apps/api/.env` once approved: `KIPPS_CALL_OFFER_TEMPLATE=call_offer`, `KIPPS_VISIT_DAY_TEMPLATE=visit_day`, `KIPPS_VISIT_MISSED_TEMPLATE=visit_missed`, `KIPPS_VISIT_FEEDBACK_TEMPLATE=visit_feedback`, `KIPPS_OPTIN_TEMPLATE=updates_optin`, `KIPPS_REP_ARRIVED_TEMPLATE=buyer_arrived`. Until then the code logs instead of sending.

---

### Task 1: Schema, env and consent log

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (model `Lead`, new model `ConsentRecord`)
- Create: migration `apps/api/prisma/migrations/20261217120000_next_level/migration.sql`
- Modify: `apps/api/src/env.ts`
- Create: `apps/api/src/services/consentService.ts`, `apps/api/src/services/consentService.test.ts`

**Interfaces:**
- Produces on `Lead`: `firstContactAt DateTime?`, `lastInboundAt DateTime?`, `visitAttendedAt DateTime?`, `visitFeedback String?` (`good|ok|bad`), `objection String?`, `followUpOptIn Boolean?`, `monthlyIncome Int?`, `existingEmi Int?`, `savingsInr Int?`, `affordability String?` (`yes|stretch|no`), `downPaymentGapInr Int?`, relation `consents ConsentRecord[]`.
- Produces model `ConsentRecord { id cuid, leadId, lead (cascade), kind String, source String, detail Json?, at DateTime @default(now()) }` with `@@index([leadId, at])`. `kind` ∈ `whatsapp_optin | updates_optin | updates_optout | optout | optin_again | call_request`.
- Produces env (all `optional` unless noted): `KIPPS_CALL_OFFER_TEMPLATE`, `KIPPS_VISIT_DAY_TEMPLATE`, `KIPPS_VISIT_MISSED_TEMPLATE`, `KIPPS_VISIT_FEEDBACK_TEMPLATE`, `KIPPS_OPTIN_TEMPLATE`, `KIPPS_REP_ARRIVED_TEMPLATE`, `VISIT_DAY_HOURS` (default 2), `VISIT_NOSHOW_MINUTES` (default 60), `VISIT_FEEDBACK_HOURS` (default 3), `FOLLOWUP_WINDOW_DAYS` (default 7), `OPTIN_ASK_DAYS` (default 6), `BROKER_NAME` (default "Chhaano Demo Realty"), `BROKER_RERA` (default "A52100000000", a sample).
- Produces `recordConsent(leadId: string, kind: ConsentKind, source: string, detail?: Record<string, unknown>): Promise<void>` and `type ConsentKind`.

- [ ] **Step 1: Write the failing test** `consentService.test.ts` (DB test, guarded by `DB_TESTS === "1"` like `openQuestion.flow.test.ts`): `recordConsent(lead.id, "call_request", "buyer_tap", { at })` → one `ConsentRecord` row with that kind and source, and one `consent.call_request` event on the lead.
- [ ] **Step 2:** Start PGlite (memory `chhaano-dev-db-and-tests`), point `DATABASE_URL` at it in the shell, run `DB_TESTS=1 npx vitest run src/services/consentService.test.ts` from `apps/api`. Expected: FAIL (module missing).
- [ ] **Step 3:** Add the columns, model and env. Create the migration with `npx prisma migrate dev --name next_level` against PGlite (rename the folder to `20261217120000_next_level` if Prisma names it otherwise). Implement `recordConsent` (row + event in one `$transaction`). In `findOrCreateLead` (qualificationService) and the intake path in `leadService.ts`, call `recordConsent(lead.id, "whatsapp_optin", consentSource)` when a lead is created with consent.
- [ ] **Step 4:** Run the test and `pnpm typecheck`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(phase-10): consent log, new lead fields and env for visit, loan and call-offer flows`.

---

### Task 2: Buyer taps watcher

**Files:**
- Create: `packages/shared/src/buyerTap.ts`, `packages/shared/src/buyerTap.test.ts`
- Create: `apps/api/src/services/buyerTapWatch.ts`, `apps/api/src/services/buyerTapWatch.test.ts`
- Create: `apps/api/src/services/tapHandlers.ts`
- Modify: `apps/api/src/worker.ts` (after `detectRepAcks`, same `loadChats`)
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces `type BuyerTap = "call_me" | "no_call" | "arrived" | "reschedule" | "feedback_good" | "feedback_ok" | "feedback_bad" | "optin_yes" | "optin_no"`.
- Produces `parseBuyerTap(content: unknown): BuyerTap | null`. Strips a leading `Button:`. Exact button labels from Task 0 map 1:1. Typed text also counts for: `call_me` ("call karo", "call kijiye", "call me", "phone karo", "mujhe call karo") unless it has a negation ("mat", "nahi", "don't") → `no_call`; `arrived` ("pahunch gaya", "pahunch gayi", "reached", "aa gaya"). Feedback and opt-in only from exact button labels.
- Produces `buyerTapsInChats(chats: readonly KippsChat[], now: Date, maxAgeMs = 2 * 60 * 60 * 1000): Array<{ phone: string; tap: BuyerTap; at: Date }>` (E.164 phone, oldest first, role `"user"` only).
- Produces `detectBuyerTaps(now?: Date, loadChats?: () => Promise<KippsChat[]>): Promise<number>`: skips phones that are reps, are not a lead, or are simulated leads; skips a tap already recorded (event `buyer.tap` on that lead with the same `tap` and `at` ISO); otherwise writes `buyer.tap`, sets `lead.lastInboundAt = max(existing, at)`, then calls `handleTap`.
- Produces `handleTap(lead: Lead, tap: BuyerTap, at: Date): Promise<void>` in `tapHandlers.ts`: in this task every tap only logs; Tasks 4, 5 and 7 fill in their cases.

- [ ] **Step 1: Write failing tests**
  - `buyerTap.test.ts`: `parseBuyerTap("Button: Pahunch gaya") === "arrived"`; `"Button: Reschedule karna hai" → "reschedule"`; `"Button: Haan, call karo" → "call_me"`; `"call mat karo" → "no_call"`; `"Button: Pasand nahi aayi" → "feedback_bad"`; `"Button: Haan, bhejte raho" → "optin_yes"`; `"price kya hai" → null`; `"Button: Call kar liya" → null` (that is the rep's button).
  - `buyerTapWatch.test.ts` (pure part, no DB): `buyerTapsInChats` drops a 3-hour-old tap and assistant messages, returns taps oldest first.
  - `buyerTapWatch.test.ts` (DB part, guarded): the same chat passed twice to `detectBuyerTaps` → 1 `buyer.tap` event (Review Focus 1); a tap from a rep's phone and from an unknown phone → 0 events (Review Focus 2).
- [ ] **Step 2:** Run `npx vitest run` in `packages/shared` and the API tests. Expected: FAIL.
- [ ] **Step 3:** Implement as specified; wire into `worker.ts` with the same `.catch` + log pattern as `detectRepAcks`.
- [ ] **Step 4:** Run tests + typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): read buyer button taps from Kipps chats`.

---

### Task 3: 30-second rep brief

**Files:**
- Create: `packages/shared/src/repBrief.ts`, `packages/shared/src/repBrief.test.ts`
- Modify: `apps/api/src/services/escalationService.ts` (`sendCard`, `withQuestion` callers)

**Interfaces:**
- Produces `repBrief(lead: { budget?: string | null; bhk?: string | null; location?: string | null; timelineMonths?: number | null; decisionMaker?: string | null; loanStatus?: string | null; affordability?: string | null; downPaymentGapInr?: number | null; objection?: string | null; visitFeedback?: string | null }, openQuestion?: string): string`. Parts in this order, each only when known, joined with ` · `: `Budget ₹85L`, `3 BHK`, `Wakad`, `buying in 2 months`, `decides: family`, `loan: pre-approved` or `down payment short ₹8L`, `visit: pasand nahi aayi`, `objection: price`, `Asked: <question>`. Uses the `formatInr` helper it defines (`₹85L`, `₹1.2Cr`). Max 600 chars, cut with `…`. No newlines.
- `sendCard` sends `why` = `${whyHot} · ${repBrief(...)}` (replaces `withQuestion`; keep `withQuestion` exported if its tests need it).

- [ ] **Step 1: Write failing tests**: full lead → exactly `"Budget ₹85L · 3 BHK · Wakad · buying in 2 months · decides: family · down payment short ₹8L · objection: price · Asked: parking kitni hai?"`; empty lead → `""`; a 2,000-char question → length ≤ 600 and no `\n`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; use in `sendCard`.
- [ ] **Step 4:** Run shared + API tests (escalation tests still pass). Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): rep card carries a one-line buyer brief`.

---

### Task 4: AI call only on request

**Files:**
- Modify: `apps/api/src/services/followUpService.ts`
- Modify: `apps/api/src/services/escalationService.ts` (`callBuyerAfterNoAck`)
- Modify: `apps/api/src/services/tapHandlers.ts`
- Modify: `packages/shared/src/qualification.ts` (field `call_request: flag`)
- Modify: `apps/api/src/routes/hooks.ts`
- Test: `apps/api/src/services/followUpService.test.ts`, `apps/api/src/services/noReplyCall.test.ts`, new `apps/api/src/services/callOffer.test.ts`

**Interfaces:**
- `TemplateKind` gains `"call_offer"`; `templateParams("call_offer", lead)` = `[name, PROJECT_NAME]`; `templateName.call_offer = env.KIPPS_CALL_OFFER_TEMPLATE`.
- `Planned` gains `"call_offer"`. `sendLeadOpener` now plans `call_offer` (due `NO_REPLY_CALL_MINUTES` later), not `no_reply_call`.
- In `sendDueFollowUps`: kind `call_offer` → skip if the buyer replied (same `buyerReplied` check) else `sendBuyerTemplate(lead, "call_offer")`. Kind `no_reply_call` (old rows still in the DB) and `NO_ACK_CALL` → **send `call_offer` instead of calling** (event `call.offered`, reason kept in payload).
- `callBuyerAfterNoAck(leadId, now)` → sends `call_offer` (via `offerCall`) instead of `startNoReplyCall`.
- Produces `offerCall(lead: Lead, via: "no_reply" | "rep_no_ack"): Promise<SendOutcome>` (sends the template, writes `call.offered`).
- `startNoReplyCall(lead, via, now)` keeps its signature; `via` must be `"buyer_tap" | "chat_request" | "demo"` (type it as a union `CallVia`). The demo route `POST /demo/no-reply/:leadId` in `routes/escalations.ts` passes `"demo"`.
- `handleTap`: `call_me` → `recordConsent(lead.id, "call_request", "buyer_tap")` then `startNoReplyCall(lead, "buyer_tap")`; `no_call` → event `call.declined`.
- Hook: when `call_request` is true, the hook runs `recordConsent(..., "call_request", "chat")` + `startNoReplyCall(lead, "chat_request")` in the background and adds `call: "calling now"` (or `"call after 9 AM"` when deferred) to the reply.

- [ ] **Step 1: Write failing tests**
  - `followUpService.test.ts`: `templateParams("call_offer", { firstName: "Asha", … })` → `["Asha", "Demo Heights"]`.
  - `callOffer.test.ts` (DB, guarded): a lead whose opener went out and who never replied → after the due time, `sendDueFollowUps` writes `call.offered`/`template.logged` with kind `call_offer` and **no** `call.started` event. A PENDING legacy `no_reply_call` row → same result.
  - `callOffer.test.ts`: `handleTap(lead, "call_me", at)` with `KIPPS_VOICEBOT_ID` unset → `call.logged` event with `via: "buyer_tap"` and one `call_request` ConsentRecord.
  - Update `noReplyCall.test.ts` expectations that assumed the automatic call.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement as specified. Add to `nextStep` in hooks: "If the buyer asks for a call, set call_request=true in save_qualification and say: 'Ji, hamari AI assistant abhi call karegi.'"
- [ ] **Step 4:** Run all API tests (non-DB and PGlite DB suite). Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): AI calls only when the buyer asks; timers offer a call instead`.

---

### Task 5: Visit day, no-show and post-visit feedback

**Files:**
- Modify: `apps/api/src/services/followUpService.ts`
- Modify: `apps/api/src/services/tapHandlers.ts`
- Create: `packages/shared/src/objection.ts`, `packages/shared/src/objection.test.ts`
- Modify: `packages/shared/src/qualification.ts` (field `objection: text`)
- Modify: `apps/api/src/services/qualificationService.ts` (save `objection`)
- Modify: `apps/api/src/services/escalationService.ts` (add `sendArrivedNotice`)
- Test: `apps/api/src/services/followUpService.test.ts`, new `apps/api/src/visitDay.flow.test.ts`

**Interfaces:**
- `TemplateKind` gains `"visit_day" | "visit_missed" | "visit_feedback"`. Params: `visit_day` = `[name, timeText(visitSlot), PROJECT_NAME, PROJECT_ADDRESS]`; `visit_missed` = `[name, PROJECT_NAME]`; `visit_feedback` = `[name, PROJECT_NAME]`.
- `Planned` gains `"visit_day" | "visit_check" | "visit_feedback"`. `followUpDue`:
  - `visit_day`: `visitSlot − VISIT_DAY_HOURS`; if that is past but the slot is ahead → now; no slot or slot past → null.
  - `visit_check`: `visitSlot + VISIT_NOSHOW_MINUTES`.
  - `visit_feedback`: `visitSlot + VISIT_FEEDBACK_HOURS`.
  - Demo (`FOLLOWUP_DEMO_MINUTES` = N): `visit_day` now+N, `visit_check` now+2N, `visit_feedback` now+3N.
- `afterQualification` on a new slot: plans all three besides the existing confirmation + reminder. `plan()` re-plans these three kinds like `visit_reminder` (a moved slot moves them, even if already SENT/SKIPPED for the old slot).
- `sendDueFollowUps`: `visit_day` → template; `visit_check` → if `visitAttendedAt` is null: send `visit_missed`, event `visit.no_show`, else SKIPPED `attended`; `visit_feedback` → only if `visitAttendedAt` set, else SKIPPED `not_attended`. All three are SKIPPED `no_visit` when the lead has no `visitSlotText`.
- `handleTap`: `arrived` → set `visitAttendedAt = at` (first tap only), event `visit.attended`, `sendArrivedNotice(lead)`; `reschedule` → event `visit.reschedule_requested` (Riya asks for a new slot in the chat; the new save re-plans); `feedback_good|ok|bad` → `visitFeedback` = `good|ok|bad`, event `visit.feedback`, `openEscalation(lead.id, { why: "Visit feedback: bahut achhi — booking ke liye call karein" })` (ok: "theek thi", bad: "pasand nahi aayi").
- Produces `sendArrivedNotice(lead: Lead): Promise<void>`: sends `KIPPS_REP_ARRIVED_TEMPLATE` to the lead's latest escalation's rep (or the primary rep) with `[name + " …" + last4, timeText(visitSlot), repBrief(lead)]`; logs `arrived.logged` when unset.
- Produces `parseObjection(text: string | null | undefined): "price" | "size" | "location" | "loan" | "possession" | "other" | undefined`. Saved as `lead.objection = "<category>: <text up to 120 chars>"`.

- [ ] **Step 1: Write failing tests**
  - `followUpService.test.ts`: slot `2026-12-21T11:00+05:30`, now 14 Dec → `visit_day` due 21 Dec 09:00 IST, `visit_check` 12:00 IST, `visit_feedback` 14:00 IST; slot in 1 hour → `visit_day` due now; slot text "Saturday shaam" (no parsed slot) → all three null (Review Focus 4).
  - `objection.test.ts`: "bahut mehenga hai" → price; "flat chhota laga" → size; "office se door hai" → location; "loan nahi milega" → loan; "possession late hai" → possession; "bas aise hi" → other.
  - `visitDay.flow.test.ts` (DB, guarded): save with slot A → 3 PENDING rows at A's times; save with slot B → same 3 rows now at B's times (Review Focus 3); `handleTap(lead, "arrived")` twice → `visitAttendedAt` keeps the first time, one `visit.attended`; `visit_check` after arrival → SKIPPED `attended`; without arrival → `visit.no_show`; `feedback_bad` tap → `visitFeedback = "bad"` and a PENDING escalation.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. In hooks `nextStep`, add: after "Reschedule karna hai" ask for a new slot and save it as visit_slot; after "Theek thi"/"Pasand nahi aayi" ask "Kya cheez pasand nahi aayi?" and save the answer as `objection`.
- [ ] **Step 4:** Run tests + typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): visit day buttons, no-show check and post-visit feedback`.

---

### Task 6: Loan Mitra

**Files:**
- Create: `packages/shared/src/loan.ts`, `packages/shared/src/loan.test.ts`
- Modify: `packages/shared/src/qualification.ts` (fields `monthly_income`, `existing_emi`, `savings`: `text`)
- Modify: `packages/shared/src/score.ts` (`LeadSignals.affordability`, `tierFor`)
- Modify: `apps/api/src/services/qualificationService.ts`, `apps/api/src/routes/hooks.ts`

**Interfaces:**
- Produces `parseMonthlyInr(raw: string | null | undefined): number | undefined`: like `parseBudgetInr` but a bare number under 1,000 means thousands ("90" → 90,000; "1.2 lakh" → 120,000; "pata nahi" → undefined).
- Produces `loanCheck(input: { priceInr: number; monthlyIncome: number; existingEmi?: number; savingsInr?: number; ratePct?: number /* 8.5 */; years?: number /* 20 */; foir?: number /* 0.5 */; ltv?: number /* 0.8 */ }): { maxLoanInr: number; loanInr: number; emiInr: number; downPaymentInr: number; gapInr: number; fits: "yes" | "stretch" | "no" }`.
  - `maxEmi = income × foir − existingEmi` (floor 0); `maxLoan` = present value of `maxEmi` over `years×12` months at `ratePct/12`; `loan = min(price × ltv, maxLoan)`; `emi` = EMI on `loan`; `downPayment = price − loan`; `gap = max(0, downPayment − (savings ?? 0))`.
  - `fits`: `gap === 0` → yes; `gap ≤ 10% of price` → stretch; else no. Round rupees to the nearest 1,000.
- Produces `loanCheckText(c: LoanCheck): string`: "Estimate: loan ~₹62L, EMI ~₹54k/mahina. Down payment ₹23L; aapki savings ke baad ₹8L aur chahiye. Ye sirf estimate hai, bank approval nahi." (no gap → "…aapki savings kaafi hain.").
- `LeadSignals.affordability?: "yes" | "stretch" | "no"`; `tierFor` gets `affordability` and turns a would-be HOT (no visit booked) into WARM with reason `"down payment gap"` when `"no"`. A booked visit stays HOT (existing rule).
- Price used: the buyer's budget (`parseBudgetInr`) if known, else the low end of their BHK in `PROJECT_UNITS` (Task 9 defines it; until then use `DEMO_PROJECT.budgetMinInr`).
- Hook reply: `loan_check: string` when income is known; `nextStep` line "Tell the buyer the loan_check text word for word."

- [ ] **Step 1: Write failing tests** (`loan.test.ts`, `score.test.ts`):
  - `loanCheck({ priceInr: 85e5, monthlyIncome: 150000, existingEmi: 10000, savingsInr: 15e5 })` → `loanInr` 6,800,000, `emiInr` ≈ 59,000 (±1,000), `downPaymentInr` 1,700,000, `gapInr` 200,000, `fits: "stretch"`.
  - `monthlyIncome: 40000, savingsInr: 5e5, priceInr: 85e5` → `fits: "no"`.
  - `parseMonthlyInr("90") === 90000`, `("1.2 lakh") === 120000`, `("pata nahi") === undefined` (Review Focus 5).
  - `tierFor` with score 80, timeline 2, in band, `affordability: "no"` → WARM with "down payment gap"; same with a visit slot → HOT.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; `scoreLead` passes `s.affordability` into `tierFor`. Save `monthlyIncome`, `existingEmi`, `savingsInr`, `affordability`, `downPaymentGapInr` (= `gapInr`) on the lead in `scoreAndPersist` (keep earlier values when a later save omits them, like `known` does).
- [ ] **Step 4:** Run shared + API tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): Loan Mitra down-payment and EMI check in the chat`.

---

### Task 7: 7-day follow-up clock + opt-in

**Files:**
- Modify: `apps/api/src/services/followUpService.ts`, `apps/api/src/services/tapHandlers.ts`, `apps/api/src/services/qualificationService.ts`, `apps/api/src/services/leadService.ts`
- Test: `apps/api/src/services/followUpService.test.ts`, new `apps/api/src/optin.flow.test.ts`

**Interfaces:**
- Produces `promoAllowed(lead: Pick<Lead, "followUpOptIn" | "lastInboundAt" | "createdAt">, now: Date): boolean` = `followUpOptIn === true` OR `now − max(lastInboundAt, createdAt) ≤ FOLLOWUP_WINDOW_DAYS days`. `followUpOptIn === false` → always false.
- Promotional kinds: `warm_nurture`, `call_offer`, `updates_optin`. In `sendDueFollowUps`, a promotional row with `promoAllowed === false` → SKIPPED `outside_7_day_window`. Utility kinds (visit_*) are never blocked.
- `TemplateKind` + `Planned` gain `"updates_optin"` (params `[name, PROJECT_NAME]`). Planned when a lead turns WARM or COLD (in `afterQualification`), due `max(lastInboundAt, createdAt) + OPTIN_ASK_DAYS days` (demo: now + N).
- `lastInboundAt` is set to now on every `save_qualification` and on a repeat enquiry merge in `leadService.ts`.
- `handleTap`: `optin_yes` → `followUpOptIn = true` + `recordConsent(…, "updates_optin", "buyer_tap")`; `optin_no` → `followUpOptIn = false` + `recordConsent(…, "updates_optout", "buyer_tap")`.
- `stoppedOnWhatsApp` writes `recordConsent(…, "optout", "whatsapp_stop")` when it moves a lead to OPTOUT.

- [ ] **Step 1: Write failing tests**: `promoAllowed` true on day 6, false on day 8, true on day 30 with opt-in, false with `followUpOptIn: false` on day 1. DB flow: a WARM lead's nurture due on day 8 without opt-in → SKIPPED `outside_7_day_window`; after `optin_yes` → sent/logged.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): 7-day follow-up window with an updates opt-in`.

---

### Task 8: Funnel dashboard + speed to lead

**Files:**
- Modify: `apps/api/src/services/followUpService.ts` (`sendLeadOpener` sets `firstContactAt`), `apps/api/src/services/qualificationService.ts` (`findOrCreateLead` / first save sets `firstContactAt` if null)
- Modify: `apps/api/src/routes/stats.ts`
- Modify: `apps/web/src/components/overview-board.tsx`, `apps/web/src/app/(app)/dashboard/leads/[id]/page.tsx`
- Test: `apps/api/src/app.test.ts` (DB, guarded) or a new `stats.flow.test.ts`

**Interfaces:**
- `/api/stats/funnel` adds `visits: { booked: number; attended: number; noShow: number; feedback: { good: number; ok: number; bad: number } }` (booked = leads with `visitSlotText`; attended = `visitAttendedAt` not null; noShow = leads with a `visit.no_show` event; feedback from `visitFeedback`) and `speedToLead: { medianSeconds: number | null; count: number }` (median of `firstContactAt − createdAt` over leads in scope with `firstContactAt`).
- Overview board: a "Visit funnel" row (Booked → Attended → Feedback good) and a "Speed to lead" stat ("replied in 42 s median"). Lead page: "First reply in X" + visit status (booked / attended at / no-show / feedback).

- [ ] **Step 1: Write the failing test**: 3 leads (one attended + good feedback, one no-show, one booked only) → `visits` = `{ booked: 3, attended: 1, noShow: 1, feedback: { good: 1, ok: 0, bad: 0 } }`; `firstContactAt` 30 s, 60 s and 90 s after create → `speedToLead` = `{ medianSeconds: 60, count: 3 }` (same `sorted[floor(n/2)]` rule as `medianAckMinutes`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement API + UI. Keep the existing glass styling of `overview-board.tsx`.
- [ ] **Step 4:** Run tests, `pnpm typecheck`, and open the dashboard (`next build` + start on :3001 per memory) to see the cards render with the simulated data.
- [ ] **Step 5: Commit** `feat(phase-10): visit funnel and speed-to-lead on the dashboard`.

---

### Task 9: Sach Sheet + trust line

**Files:**
- Create: `packages/shared/src/cost.ts`, `packages/shared/src/cost.test.ts`
- Modify: `packages/shared/src/qualification.ts` (field `wants_cost_sheet: flag`)
- Modify: `apps/api/src/routes/hooks.ts`

**Interfaces:**
- Produces `PROJECT_UNITS: readonly { bhk: "2" | "3"; carpetMinSqft: number; carpetMaxSqft: number; priceMinInr: number; priceMaxInr: number }[]` = 2 BHK 750–820 sq ft ₹72L–₹85L; 3 BHK 1,050–1,150 sq ft ₹98L–₹1.18Cr. These match `Demo Heights - Knowledge Base text (15 Dec).md`: change both together.
- Produces `costSheet(bhk: string | null | undefined): { bhk: string; carpet: string; base: string; stampDutyInr: [number, number]; registrationInr: 30000; maintenanceDepositInr: [number, number]; allInInr: [number, number] } | null`. Base already includes GST and parking (KB). Stamp duty 6% of base; registration ₹30,000 flat; maintenance deposit = 24 months × ₹3.5 × carpet. Unknown BHK → null.
- Produces `costSheetText(sheet, rera: string, possession: string): string`, one line, ` · ` separated: "2 BHK, carpet 750–820 sq ft · Price ₹72L–₹85L (GST + parking included) · Stamp duty ~₹4.3L–₹5.1L · Registration ₹30,000 · Maintenance deposit ~₹63k–₹69k · All-in ~₹77L–₹91L · RERA P52100000000 · Possession Dec 2028".
- Produces `trustLine(rera: string, possession: string): string` = "RERA <rera> · Possession <possession>".
- Hook reply: `cost_sheet` when `wants_cost_sheet` is true and the BHK is known; `nextStep`: "Send cost_sheet word for word when the buyer asks the price or total cost."

- [ ] **Step 1: Write failing tests**: `costSheet("2")` → stamp duty `[432000, 510000]`, maintenance `[63000, 68880]` (24 × 3.5 × 750 / 820), all-in = base + stamp + 30,000 + maintenance; `costSheet("4")` → null; `costSheetText` has no `\n` and contains "RERA".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; in Task 6's loan price fallback, use `PROJECT_UNITS` low price for the buyer's BHK.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(phase-10): Sach Sheet all-in cost and trust line in the chat`.

---

### Task 10: CP Shield proof pack + consent log UI

**Files:**
- Create: `apps/api/src/services/proofService.ts`, `apps/api/src/services/proofService.test.ts`
- Modify: `apps/api/src/routes/leads.ts`
- Create: `apps/web/src/app/(app)/dashboard/leads/[id]/proof/page.tsx`
- Modify: `apps/web/src/app/(app)/dashboard/leads/[id]/page.tsx` (consent log list + "Proof pack" link)

**Interfaces:**
- Produces `buildProofPack(leadId: string): Promise<ProofPack | null>` where `ProofPack = { broker: { name: string; rera: string }; lead: { name: string | null; phoneMasked: string; project: string }; firstEnquiryAt: string; firstContactAt: string | null; enquiries: { source: string; at: string }[]; consents: { kind: string; source: string; at: string }[]; visit: { slot: string | null; confirmationSentAt: string | null; attendedAt: string | null; feedback: string | null }; timeline: { type: string; at: string }[]; generatedAt: string; sha256: string }`. Phone masked to `+91 ••••• •1234`. `timeline` = this lead's events of types `lead.created, template.sent, qual.saved, visit.attended, visit.feedback, card.sent, escalation.acked` (ISO times, oldest first). `sha256` = hex SHA-256 of the JSON of every other field (stable key order), so a developer can check the pack was not edited.
- Route: `GET /api/leads/:id/proof` behind `requireServer`; 404 when no lead.
- Web proof page: printable A4 layout (title "Lead registration proof", broker, buyer, timeline table, hash at the bottom), a "Print / Save PDF" button using `window.print()`.

- [ ] **Step 1: Write failing tests** (DB, guarded): a lead with an enquiry, a consent, a sent confirmation and an attended visit → pack fields filled, `phoneMasked` ends in the last 4 digits and does not contain the full number, `sha256` is 64 hex chars and changes when an event is added; unknown id → null.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement API + pages.
- [ ] **Step 4:** Run tests, typecheck, open the proof page for a test lead and print preview it.
- [ ] **Step 5: Commit** `feat(phase-10): CP Shield proof pack and consent log on the lead page`.

---

### Task 11 (with the user): Kipps setup, env, Neon migration

Not code. Do it through the user's Brave (memory `kipps-whatsapp-agent-live-setup` has the CDP recipe) or let the user click.

- [ ] Add parameters to `save_qualification` on **both** agents (WhatsApp + voice): `call_request` (boolean), `monthly_income`, `existing_emi`, `savings`, `objection` (strings), `wants_cost_sheet` (boolean). Verify via `GET /speech/voicebot-functions/<agent>/?bot_type=whatsapp`.
- [ ] WhatsApp prompt (section C2 of `Kipps pe paste karne wala content (13 Dec).md`, edit there first): ask income/EMIs/savings after budget ("sirf estimate ke liye"); on a call request set `call_request`; after the visit buttons follow the hook's `next`; send `cost_sheet` / `loan_check` text word for word; never reword the handoff line.
- [ ] Voice prompt (C4): first sentence "Namaste, main Chhaano ki AI assistant Riya bol rahi hoon." Add the loan questions.
- [ ] Knowledge Base: add the stamp duty / registration / maintenance lines if missing; re-Train.
- [ ] User adds the Task 0 template env vars plus `BROKER_NAME`, `BROKER_RERA` to `apps/api/.env` (Claude must not read it).
- [ ] Ask the user, then run the migration on Neon via the direct non-pooler host (memory `chhaano-neon-dns-and-migrations`): `npx prisma migrate deploy`.
- [ ] Restart the API (check `/health` uptime first; ask before stopping the user's process).

### Task 12 (with the user): live tests on a phone

Use a buyer number other than …3746 (that chat is in handoff holding mode). `FOLLOWUP_DEMO_MINUTES=2` for speed.

- [ ] Form lead, no reply → `call_offer` arrives → tap "Haan, call karo" → call rings, opens with the AI line → `call_request` consent on the lead page.
- [ ] Chat → loan questions → `loan_check` text in chat → lead page shows affordability.
- [ ] Ask price → cost sheet in chat with RERA.
- [ ] Book a visit → `visit_day` → tap "Pahunch gaya" → rep phone gets `buyer_arrived` with brief → `visit_feedback` → "Pasand nahi aayi" → Riya asks why → objection saved → rep card.
- [ ] Book a visit and don't tap → `visit_missed` → "Reschedule karna hai" → new slot → rows moved.
- [ ] WARM lead → `updates_optin` → "Haan, bhejte raho" → opt-in in consent log.
- [ ] Dashboard: visit funnel and speed to lead show these leads (scope "Real"); proof pack prints.
- [ ] Note every failure; fix in code with a `fix(phase-10)` commit before Task 13.

### Task 13: README, video, submission

- [ ] README: remove the voice-note claim (voice notes fail on Kipps without an OpenAI key); refresh "What works today" (rep card `rep_lead_assigned` + "Call kar liya" ack work since 16 Dec); add rows for every Task 2–10 feature to "How we used Kipps.AI"; add a "Why: real pain points" section citing the research report's independent sources only (no vendor uplift numbers: no "7×", "40–60%", "38%→78%").
- [ ] Export the mermaid architecture to `docs/architecture.png` (e.g. `npx @mermaid-js/mermaid-cli -i … -o docs/architecture.png`), add it to the README with the new flows.
- [ ] Rewrite `Judge demo script (16 Dec).md` (outside the repo) for ≤ 5 min: phone first → loan check → visit day tap → rep brief → feedback → dashboard funnel → proof pack → 500 → 15 (simulated, say so).
- [ ] User records and edits the video; link it in the README.
- [ ] User sends the Kipps bug report (`C:\Users\saksh\Downloads\Kipps bug report (16 Dec)\email.txt`) to the address on the hackathon page.
- [ ] Ask the user, then push `main`; check the repo is public and the README renders.
- [ ] User submits the form (https://forms.gle/evkAvZajzZC7c4UFA) by the evening of 23 Dec.

## Schedule

| Date | Tasks |
|---|---|
| 17 Dec night | Task 0 (user), Task 1, Task 2 |
| 18 Dec | Tasks 3, 4, 5 |
| 19 Dec | Tasks 6, 7 |
| 20 Dec | Tasks 8, 9, 10 (cut 10, then 9, if behind: they go on the roadmap slide) |
| 21 Dec | Tasks 11, 12 |
| 22 Dec | Task 13 |
| 23 Dec | Buffer; submit by the evening |
