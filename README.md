# Chhaano

**A WhatsApp agent that qualifies real-estate leads in Hinglish, books the site visit with the whole family, and makes sure a hot buyer gets called.**

*Kipps.AI Agentic AI Hackathon, Season 2 · Sales track: "WhatsApp Lead-to-Booking"*

| | |
|---|---|
| **Website** | https://chhaano-sigma.vercel.app |
| **Dashboard** | https://chhaano-sigma.vercel.app/dashboard (login needed: it shows buyers' phone numbers) |
| **API status** | https://chaano-ai.onrender.com/health |
| **Demo video** | https://youtu.be/aMpp336ksKg (5 min walkthrough, live run on 22 Dec) |

> [!IMPORTANT]
> **Judges: the demo login for the dashboard is in our hackathon submission form.** It is kept out of this public repo because the dashboard shows buyers' phone numbers and can send WhatsApp messages.

## See it working

From the live run on 22 December: real WhatsApp, real Kipps agents. The buyer is a team member and Demo Heights is a sample project. Phone numbers and the family link are masked.

<table>
  <tr>
    <td align="center" valign="top" width="45%"><img src="docs/screenshots/1-chat-family-link.webp" alt="WhatsApp chat: Riya answers cost and loan questions, then sends a message for the buyer to forward to his wife"><br><b>1. "Final decision wife karegi"</b><br>Riya gives the cost sheet and a loan estimate, then a message to forward</td>
    <td align="center" valign="top" width="26%"><img src="docs/screenshots/2-family-page.webp" alt="Family page: Sunday 11am visit picked, and a question about the pool, gym and maintenance answered"><br><b>2. The family decides</b><br>Picks a slot and asks questions. No app, no login</td>
    <td align="center" valign="top" width="29%"><img src="docs/screenshots/3-rep-card.webp" alt="Rep's card page: hot buyer, 8 minutes left, the reason, and a Call kar liya button"><br><b>3. The rep is on the clock</b><br>Why the buyer is hot, and one tap to close it</td>
  </tr>
</table>

**4. Every point has a reason.** Fixed rules score the lead, not the LLM.

<img src="docs/screenshots/4-score.webp" alt="Lead page: score 75 out of 100, with the points and the buyer's answer for each of the ten signals">

<table>
  <tr>
    <td align="center" valign="top" width="52%"><img src="docs/screenshots/5-ai-call.webp" alt="Kipps call log: a Hindi call transcript with the save_qualification function call"><br><b>5. The AI call, in Hindi</b><br>Kipps call log from an earlier run that day: 2.48 s average latency, answers saved</td>
    <td align="center" valign="top" width="48%"><img src="docs/screenshots/6-kipps-contacts.webp" alt="Kipps Contacts: the buyer tagged chhaano, family-engaged, hot-lead, human-handoff and visit-booked"><br><b>6. The same buyer in Kipps Contacts</b><br>Tags follow the lead's real state</td>
  </tr>
</table>

## The problem

A broker gets hundreds of leads a month from portals, ads and Excel sheets. Most are duplicates, junk or "just looking". Reps dial them all, so the few real buyers wait, and another broker calls them first.

When a buyer is serious, the chat often stops at *"wife se puchna padega"*. The people who decide were never in the conversation.

## What Chhaano does

```
Lead (form / Excel / CSV / WhatsApp)
  → SAVE       normalise the phone, drop junk, merge duplicates, sync to Kipps Contacts
  → ACTION     Riya, the Kipps WhatsApp agent, qualifies the buyer in Hinglish
  → DECIDE     fixed rules score the answers: HOT · WARM · COLD · JUNK
  → ESCALATE   the rep gets a card that says why; no tap in 15 minutes, the backup rep gets it
  → FOLLOW-UP  visit reminders, "Pahunch gaya", "kaisa laga?", nurture, AI call if the buyer wants one
```

**The LLM only extracts the buyer's answers. Fixed, tested rules decide the score and the tier**, so every point on a lead has a reason a rep can read.

## The family loop

When a buyer says the family decides, the chat doesn't end. Riya sends a message to forward, with a signed link. The family opens it, asks questions, and picks a weekend slot.

```mermaid
sequenceDiagram
    participant B as Buyer
    participant R as Riya (Kipps agent)
    participant E as Express API
    participant F as Family
    participant S as Sales rep

    B->>R: "2 mahine mein lena hai, par wife se puchna padega"
    R->>E: save_qualification(decision_maker, timeline, ...)
    E-->>R: score + signed family link
    R->>B: Message to forward
    B->>F: Forwards it on WhatsApp
    F->>E: Opens /f/<token>, asks "School paas hai?"
    E-->>F: Answer from fixed project facts
    F->>E: Picks Sunday 11am
    E->>E: Visit booked, lead turns HOT
    E->>S: Rep card: who, why, and what they asked
    E->>B: visit_confirmation
```

- We never message the family ourselves, because they gave no consent. The buyer forwards the link.
- On the family page, an LLM may pick *which* fixed fact answers a question. It never writes the answer, so it can't invent a price or a date. If nothing fits, the question goes to the rep.

## A hot buyer is never left waiting

```mermaid
flowchart TD
    H[Lead turns HOT, or asks for a person] --> C[Card to the rep on WhatsApp<br/>why hot + 30-second brief]
    C -->|taps 'Call kar liya'| D[Done]
    C -->|card not delivered| X[Window cut to 2 minutes]
    C -->|no tap in 15 minutes| Y[Time's up]
    X --> Y
    Y --> K[Card to the backup rep]
    Y --> O[Buyer is asked: shall we call you?]
    O -->|'Haan, call karo'| V[Kipps voice agent calls<br/>9 am to 9 pm only]
```

Timers are rows in Postgres, not `setTimeout`, so a restart loses nothing. The AI calls only a buyer who asked for it, and says at the start that it is an AI.

## Architecture

```mermaid
flowchart LR
  subgraph Kipps[Kipps.AI]
    CO[Contacts<br/>fields + tags]
    WA[WhatsApp agent 'Riya'<br/>Knowledge Base, Calendar]
    VO[Voice agent]
    TP[Approved templates]
  end
  subgraph Chhaano
    WEB[Next.js<br/>website + dashboard]
    API[Express API<br/>dedupe · scoring · escalation]
    WK[Worker, every 30 s<br/>timers · follow-ups · chat watchers]
    DB[(Postgres / Neon)]
    FAM[Family page]
  end
  WEB --> API
  API <--> DB
  WK <--> DB
  API --> CO
  WA -- API Functions --> API
  VO -- API Functions --> API
  WK --> TP
  WK -- reads recent chats --> WA
  API --> VO
  FAM --> API
```

Kipps.AI is the conversation layer. Chhaano is the system of record around it.

## How we used Kipps.AI

| Kipps.AI feature | What it does here | Code |
|---|---|---|
| **Contacts API** | Every clean lead with consent becomes a contact with score, tier, budget, BHK, visit slot and reason as custom fields | [`kippsSync.ts`](apps/api/src/services/kippsSync.ts) |
| **Contact tags** | `hot-lead`, `visit-booked`, `human-handoff` and `family-engaged`, set from the lead's real state | [`leadService.ts`](apps/api/src/services/leadService.ts) |
| **WhatsApp agent** | Riya qualifies in Hinglish (Gemini 3.7 Flash) | Prompt in Kipps |
| **Knowledge Base** | Price, carpet area, possession, RERA, parking, payment plan, brochure link. A question it doesn't cover is saved for the rep, and the chat goes on | Text in Kipps |
| **API Functions** | `save_qualification` saves each answer. The reply tells Riya today's date, the next step, and the loan estimate, cost sheet or family link when needed | [`hooks.ts`](apps/api/src/routes/hooks.ts) |
| **Google Calendar** | Invite when the buyer gives an email | Kipps functions |
| **Message templates** | 13 Meta-approved templates: opener, visit sequence, nurture, call offer, opt-in, rep cards | [`followUpService.ts`](apps/api/src/services/followUpService.ts) |
| **Voice agent** | Hindi call that saves answers through the same scoring | [`kipps.ts`](apps/api/src/lib/kipps.ts) |
| **Inbox** | The rep takes over the chat after a handoff | – |

**When an agent skips a function.** In testing, Riya sometimes said "note kar liya" without calling the function. So the worker also reads recent chats and acts on what was really said: handoffs ([`handoffWatch.ts`](apps/api/src/services/handoffWatch.ts)), the rep's "Call kar liya" ([`repAckWatch.ts`](apps/api/src/services/repAckWatch.ts)), the buyer's buttons and STOP ([`buyerTapWatch.ts`](apps/api/src/services/buyerTapWatch.ts)), and visits she confirmed but did not save ([`visitWatch.ts`](apps/api/src/services/visitWatch.ts)). Whichever path arrives first wins.

## Scoring

Ten signals, 100 points, in [`score.ts`](packages/shared/src/score.ts):

| Signal | Max | Signal | Max |
|---|---|---|---|
| Purchase timeline | 20 | Engagement | 8 |
| Budget fit | 15 | Clear requirement | 8 |
| Site visit | 15 | Possession fit | 6 |
| Financing | 10 | Source, repeat enquiry | 5 |
| Decision-maker | 10 | Motivation | 3 |

Checked in this order:

1. Broker, rental, STOP and the like → **JUNK**
2. Never replied → **UNKNOWN**
3. Visit booked → **HOT**
4. The project can't serve them (budget too low, wrong BHK, wants ready-to-move) → **COLD**
5. Score 76+, buying within 3 months, budget fits → **HOT**. If the loan check shows a large down-payment gap → **WARM**
6. Score 40+ → **WARM**, else **COLD**

The weights are our proposal, not a trained model. A pilot would calibrate them on closed deals. As a check, we asked Gemini to grade 20 synthetic chats as a sales manager would. It agreed with the rules on 17 (`pnpm agreement`).

## More than lead capture

- **Loan check:** income, EMIs and savings give a rough loan estimate and down-payment gap. It is an estimate, never an approval.
- **Cost sheet:** the all-in price with stamp duty and registration, and the RERA number.
- **Visit day:** a reminder, a "Pahunch gaya" button that alerts the rep, a follow-up for a missed visit, then "kaisa laga?". Objections go back to the rep.
- **Rep Coach:** an opening line, likely blockers and what to ask, for the rep about to call. The buyer's name, phone, email and links are removed before anything goes to Gemini.
- **Proof pack:** a timestamped record of who brought the buyer, with a SHA-256 to show later edits.
- **Consent log:** every opt-in, STOP and call request, with its source and time.

## What works, and what doesn't yet

**Tested on real phones, 15–22 December**
- Form → opener → Hinglish chat → score → visit → confirmation and reminder
- Rep card delivered, and "Call kar liya" closes it
- Rep timeout, handoff to a person, STOP and START
- Cost sheet, calendar invites, nurture and opt-in messages
- AI voice call requested from the chat: connected in about 10 seconds and saved the answers
- Riya sending the family link in a live chat; the family picked a slot and asked their own questions (22 Dec)
- Saving a visit Riya confirmed but did not save (22 Dec)
- Knowledge Base answers and a calendar invite by email, on Gemini 3.7 Flash (22 Dec)

**Tested with a local database, not yet on a phone**
- If Kipps can't say whether the buyer replied, the "want a call?" offer is retried 3 times, 5 minutes apart, instead of dropped.
- When Riya answers a buyer with Kipps' "technical error" line (a failing LLM key or quota), the Overview shows a red alert.

**Known gaps**
- The voice agent asks for BHK and budget again, even when the chat already has them.
- On 22 Dec Kipps' built-in OpenAI key ran out of quota and Riya replied with an error for about 20 minutes. She now runs on Gemini 3.7 Flash with our own key.
- One project only. Demo Heights, its brochure and its RERA number are samples.
- The dashboard's funnel is **simulated**: 500 enquiries → 413 unique buyers → 13 HOT, scored with the same rules. Switch to "Real" for real leads only.

## Security and privacy

- **No consent, no message.** Form and uploaded leads without WhatsApp opt-in are stored but never sent to Kipps. Neither is junk.
- **STOP** closes the lead, cancels follow-ups and clears its Kipps tags. Only START reopens it.
- **Promotional messages** stop 7 days after the buyer's last message, unless they opt in to updates.
- Kipps calls are checked against a shared secret with a constant-time compare. The lead API answers only our Next.js server.
- Family and rep links are HMAC-signed, one per record.
- Uploaded files are private, with download links that expire in 5 minutes.
- Passwords use scrypt with a salt per user. Sessions are signed, httpOnly cookies. Sign-up needs a team code.

## Tests

| Package | Tests |
|---|---|
| `packages/shared`: scoring, phones, dates, Hindi parsing | 301 |
| `apps/api` | 467, of which 125 need a database |
| `apps/web` | 49 |

`pnpm test` skips the database tests. To run them, point `DATABASE_URL` at a **throwaway** Postgres and set `DB_TESTS=1`. They wipe the tables.

## Run locally

Needs Node 22.12+, pnpm and a Postgres database.

```bash
pnpm install

cp .env.example apps/api/.env                  # DATABASE_URL, HOOK_SECRET, SERVER_SECRET, Kipps keys
cp apps/web/.env.example apps/web/.env.local   # same SERVER_SECRET, plus SIGNUP_CODE and SESSION_SECRET

pnpm --filter @chhaano/api db:deploy           # create the tables
pnpm seed                                      # add the reps named in .env
pnpm simulate                                  # optional: 500 demo leads

pnpm dev:api                                   # http://localhost:4000/health
pnpm dev:web                                   # http://localhost:3000, sign up at /signup
```

- **Kipps:** `pnpm --filter @chhaano/api kipps:check` tests the key, and `pnpm kipps:setup` creates the contact fields. Kipps needs a public URL for its API Functions, so use ngrok or a deploy, and set `PUBLIC_API_ORIGIN` to it for the family link.
- **Templates:** a message whose template name isn't set is logged on the lead's timeline instead of sent. All names and timers are in [`env.ts`](apps/api/src/env.ts).
- **One worker only:** set `WORKER_ENABLED=false` on any second copy that shares the database, or buyers get messages twice.

## Stack

| Layer | Choice |
|---|---|
| Conversation | Kipps.AI: Contacts, WhatsApp agent, voice agent, templates |
| Web | Next.js 16, TypeScript (`apps/web`), on Vercel |
| API and worker | Express 5, TypeScript (`apps/api`), on Render |
| Database | Postgres on Neon, Prisma 7 |
| Shared rules | Scoring, parsing, zod schemas (`packages/shared`) |
| Files | Cloudinary, private |

## License

[MIT](LICENSE)
