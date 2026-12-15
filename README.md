# CHAANO_AI

**Chhaano** sorts a real-estate broker's ~500 monthly leads down to the ~15 real buyers. It dedupes and junk-filters every lead, qualifies it over a Hinglish WhatsApp chat, and hands the hot ones to a rep.
Built for the Kipps.AI Agentic AI Hackathon, Season 2 (Sales track: "WhatsApp Lead-to-Booking").

```
Next.js intake (form / Excel / CSV)
  → Express: normalise phone, junk pre-check, dedupe (Postgres)
  → Kipps.AI Contact upsert (Contacts REST API) + lead_opener template
  → WhatsApp AI agent qualifies → save_qualification → Express scores it (fixed rules, not the LLM)
  → Hot: rep card + visit booking · Warm: nurture · Cold: kept, re-scored when they reply · Junk: tag
```

## Architecture

```mermaid
flowchart LR
  subgraph SAVE
    A[Next.js intake<br/>form · Excel · CSV] --> B[Express API<br/>normalise · junk check · dedupe]
    B --> C[(Postgres / Neon)]
    B --> D[Kipps Contacts<br/>upsert + custom fields]
    B -. original file .-> F[(Cloudinary, private)]
  end
  subgraph ACTION
    D --> E[Kipps WhatsApp agent 'Riya'<br/>Hinglish qualification chat]
    E -- save_qualification API Function --> B
  end
  subgraph DECIDE_ESCALATE[DECIDE + ESCALATE]
    B --> G{Score 0–100<br/>HOT · WARM · COLD · JUNK}
    G -- HOT --> H[rep_hot_card WhatsApp template<br/>to the rep]
    H -- rep_ack API Function --> B
  end
  subgraph FOLLOW_UP[FOLLOW-UP]
    B --> I[Escalation monitor<br/>15 min, then backup rep]
    B --> J[Kipps voicebot call<br/>when the buyer goes quiet<br/>needs a Kipps calling number]
  end
  C --> K[Next.js dashboard<br/>500 → 15 funnel, call queue, lead timeline]
```

## How we used Kipps.AI

Kipps.AI is the conversation layer: it holds the contacts, runs the WhatsApp agent and sends the templates. Chhaano's Express API is the system of record around it (dedupe, scoring, escalation, audit trail).

| Stage | Kipps.AI feature | How Chhaano uses it | Code |
|---|---|---|---|
| SAVE | Contacts REST API (`/api/v1/contacts/contacts/`, `bulk_upload_text/`) | Every clean, consenting lead is upserted as a Kipps contact; Excel/CSV uploads go in bulk | `apps/api/src/services/kippsSync.ts` |
| SAVE | Template `lead_opener` | First WhatsApp to every new consenting lead from the form or an upload, capped per day (`OPENER_DAILY_CAP`) | `apps/api/src/services/followUpService.ts` |
| SAVE | Contact custom fields | `pnpm kipps:setup` creates `lead_score`, `tier`, `budget`, `bhk`, `locality`, `visit_slot`, `enquiry_count`, `why_hot`, `stage`, `project`, `lead_sources` | `packages/shared/src/kipps.ts` |
| ACTION | WhatsApp AI agent ("Riya", GPT-4.1 on Kipps) | Qualifies the buyer in Hinglish: budget, locality, BHK, timeline, loan, decision maker, visit slot | Prompt in the agent settings |
| ACTION | Agent API Functions | `save_qualification` posts each answer to `POST /hooks/kipps/qualification`; `{{phone_number}}` ties the chat to the lead | `apps/api/src/routes/hooks.ts` |
| ACTION | Knowledge Base ("Demo Heights project facts") | Riya answers price, carpet area, possession, RERA, payment plan, amenities and visit timings from it, and hands off anything it doesn't cover | Text in the Kipps Knowledge Base |
| ACTION | Voice notes + image understanding | A buyer can send a Hindi voice note or a listing screenshot; the agent reads it and saves the answers like typed text | Agent AI settings |
| DECIDE | Lead Qualification (`/campaign/leads/?lead_status=`) | Polled as a fallback when an API Function call is missed. The tier itself is decided in Express by the rubric in `packages/shared/src/score.ts` (10 signals, HOT ≥ 76), so the LLM extracts answers and fixed rules decide | `apps/api/src/services/kippsPoll.ts` |
| DECIDE | Tag Contact functions | `tag_hot_lead`, `tag_visit_booked`, `tag_human_handoff`, `tag_broker` tag the Kipps contact from inside the chat, so the Contacts screen reads like a CRM | Agent functions |
| ESCALATE | Assign to Human Agent + API Function `handoff` | Buyer asks for a person, gets upset, or wants to negotiate: `handoff` → `POST /hooks/kipps/handoff` logs the reason and sends the rep a card that says why, then the chat moves to a human in the Kipps Inbox | `apps/api/src/routes/hooks.ts` |
| ESCALATE | WhatsApp template (Meta-approved) | A rep card (`KIPPS_REP_CARD_TEMPLATE`) goes to the rep for every HOT lead; the rep's "Call kar liya" reply calls `rep_ack` → `POST /hooks/kipps/rep-ack` | `apps/api/src/services/escalationService.ts` |
| BOOK | Template `visit_confirmation` | Sent the moment the chat books a visit slot ("Sat 21 Dec, 11am" is read as IST) | `apps/api/src/services/followUpService.ts` |
| FOLLOW-UP | Templates `visit_reminder`, `warm_nurture` | Planned as `FollowUp` rows: reminder 24 h before the visit, nurture 72 h after a lead turns WARM. The worker sends them when due and skips leads that opted out or moved on | `apps/api/src/services/followUpService.ts` |
| FOLLOW-UP | Template `precall_notice` + voicebot (`/speech/phone-call/`) | A buyer who doesn't reply to `lead_opener` within `NO_REPLY_CALL_MINUTES` gets a heads-up, then an AI call (also `POST /demo/no-reply/:leadId`). Status: Kipps refuses the API call on our Free-plan account (no calling number), so the demo uses Kipps' web call to the same voicebot; Chhaano logs `call.failed` with Kipps' reason | `apps/api/src/routes/escalations.ts` |
| AUDIT | Inbox / chat logs | Full conversation per lead; Chhaano keeps its own event timeline next to it | dashboard → lead detail |

Every Kipps call goes through one client (`apps/api/src/lib/kipps.ts`) with `Api-Key` auth, a 10 s timeout and backoff on 429/5xx. Incoming API Function calls are checked with an `X-Chhaano-Secret` header (constant-time compare). Leads without WhatsApp opt-in, and junk leads, never reach Kipps.

## What works today, and what doesn't

| Works end to end (tested on a real phone) | Not yet |
|---|---|
| Form intake → dedupe → Kipps contact → `lead_opener` | Outbound AI call by API: needs a Kipps calling number (web call works) |
| Hinglish chat → `save_qualification` → score → HOT / WARM | Rep card: `rep_hot_card` hits Meta's marketing cap (131049); the UTILITY rewrite `rep_lead_assigned` is awaiting Meta approval |
| `visit_confirmation`, `visit_reminder`, `warm_nurture` delivered and read | The rep's "Call kar liya" → `rep_ack` loop, end to end |
| Delivery check: a Meta failure shows on the lead timeline within a minute | Google Calendar booking from the chat |

The 500 → 15 funnel on the dashboard is **simulated** (`pnpm simulate`, seed 2026), scored with the same rubric but never sent to Kipps. Switch the dashboard to "Real" to see only real leads. Demo Heights is a placeholder project, and its RERA number is a sample.

## Stack

| Layer | Choice |
|---|---|
| Web | Next.js (App Router) + TypeScript — `apps/web` |
| API | Node + Express 5 + TypeScript — `apps/api` |
| DB | PostgreSQL (Neon) via Prisma 7 |
| Shared | zod schemas, phone normalisation, junk rules — `packages/shared` |
| WhatsApp, voice, Contacts | Kipps.AI |

## Run locally

```bash
pnpm install
cp .env.example apps/api/.env        # fill DATABASE_URL (Neon), HOOK_SECRET, Kipps keys
pnpm --filter @chhaano/api db:deploy  # apply migrations
pnpm dev:api                          # http://localhost:4000/health
pnpm --filter @chhaano/api kipps:check  # free Kipps credential test
pnpm --filter @chhaano/api storage:check  # Cloudinary round trip (uploads, reads, deletes a tiny file)

cp apps/web/.env.example apps/web/.env.local   # set SIGNUP_CODE, SESSION_SECRET, SERVER_SECRET
pnpm dev:web                          # http://localhost:3000, sign up at /signup
```

Tests: `pnpm test`. The API's database integration tests run with `DB_TESTS=1 pnpm --filter @chhaano/api test` against the `DATABASE_URL` database (they wipe the lead tables, so never point this at production).

## API

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /health` | — | DB ping |
| `POST /hooks/kipps/ping` | `X-Chhaano-Secret` | 5-sec latency probe for Kipps API Functions |
| `POST /api/leads` | rate-limited | One lead: validate → normalise → dedupe → Kipps sync |
| `POST /api/leads/upload` | `X-Server-Secret` | `.csv` / `.xlsx`, deduped inside the file and against the DB |
| `GET /api/leads`, `GET /api/leads/:id` | `X-Server-Secret` | List with filters; detail with enquiries and event trace |
| `GET /api/files` | `X-Server-Secret` | Stored files (uploads), newest first, with import stats |
| `GET /api/files/:id/download` | `X-Server-Secret` | 5-minute signed Cloudinary link to the original file |

Leads without WhatsApp opt-in, and junk leads, are stored but never sent to Kipps.

## File storage: Cloudinary

Every file Chhaano keeps goes to Cloudinary (`apps/api/src/lib/storage.ts`), under `chhaano/<area>/<date>/`. Each uploaded Excel/CSV is saved as a **private** raw file and recorded in the `StoredFile` table, together with its import stats. Lead sheets hold phone numbers, so nothing gets a permanent public URL: `GET /api/files/:id/download` hands out a link that expires in 5 minutes. If Cloudinary is down or not configured, the import still runs and the row keeps `storageError`. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in `apps/api/.env`.

## Accounts: signup and login

People sign up at `/signup` (name, work email, password, team code) and log in at `/login`. Next.js owns the session; Express owns the users table:

```
Browser --login cookie--> Next.js (/dashboard, /api/admin/*, Server Actions) --X-Server-Secret--> Express
```

- **Team code:** every account sees the same team workspace (one broker's leads), so signup needs `SIGNUP_CODE`. Strangers can't create an account; with no code set, signups are closed.
- **Passwords:** scrypt with a random salt per user (`apps/api/src/lib/password.ts`). Unknown emails still run one scrypt, so response time doesn't reveal who has an account.
- **Session:** HMAC-signed, httpOnly, SameSite=Lax cookie holding the user id and name, 12 h.
- **Brute force:** 5 failed logins or wrong team codes lock that IP out for 10 minutes.
- `proxy.ts` sends logged-out visitors from `/dashboard` to `/login`; pages and routes check the cookie again.
- Express only answers lead-data and auth routes for callers with `SERVER_SECRET`, which never leaves the servers.
- The home page and the one-lead form at `/intake` stay public, so judges can add a lead without an account.

Roadmap: a separate workspace per broker, password reset by email, inviting teammates from the dashboard.

## Security

Secrets live only in host env vars (`.env` is git-ignored). The Kipps API key never reaches the browser. Hook calls are checked with a constant-time secret comparison.
