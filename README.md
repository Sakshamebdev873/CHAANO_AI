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
