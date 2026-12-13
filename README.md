# CHAANO_AI

**Chhaano** sorts a real-estate broker's ~500 monthly leads down to the ~15 real buyers. It dedupes and junk-filters every lead, qualifies it over a Hinglish WhatsApp chat, and hands the hot ones to a rep.
Built for the Kipps.AI Agentic AI Hackathon, Season 2 (Sales track: "WhatsApp Lead-to-Booking").

```
Next.js intake (form / Excel / CSV)
  → Express: normalise phone, junk pre-check, dedupe (Postgres)
  → Kipps.AI Contact upsert (Triage workflow webhook)
  → WhatsApp AI agent qualifies → Lead Qualification → Router tiers
  → Hot: rep card + visit booking · Warm: nurture · Cold: re-score · Junk: tag
```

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

cp apps/web/.env.example apps/web/.env.local   # set DASHBOARD_PASSWORD, SESSION_SECRET, SERVER_SECRET
pnpm dev:web                          # http://localhost:3000, login at /login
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

Leads without WhatsApp opt-in, and junk leads, are stored but never sent to Kipps.

## Login

There is one login: the broker's dashboard password (`DASHBOARD_PASSWORD`). Next.js owns it:

```
Browser --login cookie--> Next.js (/dashboard, /api/admin/*) --X-Server-Secret--> Express
```

- `/login` checks the password in a Server Action and sets an HMAC-signed, httpOnly cookie (12 h). Five wrong tries lock that IP out for 10 minutes.
- `proxy.ts` sends logged-out visitors from `/dashboard` to `/login`; pages and routes check the cookie again.
- Express only serves lead data to callers with `SERVER_SECRET`, which never leaves the servers.
- The home page and the one-lead form at `/intake` stay public, so judges can add a lead without an account.

Per-broker accounts and signup are on the roadmap (Better Auth + Prisma).

## Security

Secrets live only in host env vars (`.env` is git-ignored). The Kipps API key never reaches the browser. Hook calls are checked with a constant-time secret comparison.
