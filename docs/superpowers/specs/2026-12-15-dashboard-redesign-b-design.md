# Dashboard redesign: option B ("Sidebar + dense tables"), real data only

Date: 2026-12-15 · Status: approved by the owner in chat

## Why

The signed-in app (everything after login) grew page by page. The owner reviewed three layout options for all
12 signed-in pages on a design canvas (all in the existing dark glass theme) and picked **B: sidebar + dense
tables, console style**. Reference: canvas https://claude.ai/artifact/WRjjirpERTiuXK41vGms2x, row B
(`project/AppB.dc.html` holds every page; `B-*.dc.html` frames show one page each).

## Goals

- Every signed-in page uses B's layout in the current dark glass theme (Geist, Geist Mono, Instrument Serif italic,
  `#0b0b0d` ground, `#141416` panels, white primary, `#ff8f80` for junk/late, `#9fe0b8` for live/connected).
- **No mock data anywhere.** Every number, row, name and status on screen comes from an API endpoint. Where B
  shows something the API cannot give today, the API gains it (below).
- Same polling behaviour as today (`usePoll`, queue badge every 10 s).

## Non-goals

- Login and signup pages (they keep their current look).
- The public landing page `/`.
- New product behaviour beyond what B shows (no roles, no multi-workspace).

## Anti-goals (a failure even if it "works")

- A number or row typed into the UI instead of read from the API.
- Breaking the rep's ack link, the escalation timer, or the 500-lead simulation.
- Reverting or committing the owner's uncommitted API work (`escalations.ts`, `followUpService.ts`, `kippsSync.ts`, …).
  Edit on top of it; commit only our hunks.

## Approaches considered

1. **UI only, drop what the API lacks** (Export, Source filter, editable backup time, per-day rep counts). Fastest,
   but leaves gaps in B. Rejected by the owner: "koi bhi data mock nahi hona chahiye, sabka endpoint hona chahiye".
2. **UI plus the missing endpoints (chosen).** API first, then the UI page by page against real data.
3. Fake the missing parts client-side (e.g. compute "today" in the browser from all escalations). Rejected:
   heavy and still not the source of truth.

## What B needs from the API

Already there, no change: `/api/stats/funnel` (KPIs, funnel, tiers, stages, `junkBySource`, `junkByReason`,
escalation stats), `/api/escalations`, `/api/escalations/:id/ack`, `/api/leads/:id`, `/api/files`,
`/api/files/:id/download`, `/api/workspace` connections, `/api/auth/users/:id`, `POST /api/leads`,
`POST /api/leads/upload`.

New or changed:

| # | Endpoint | Change | Used by |
|---|---|---|---|
| 1 | `GET /api/leads` | Add `source` filter (`sources has <source>`). Add `total` (count for the same filters, ignoring cursor). | Leads: Source select, "1–10 of N" |
| 2 | `GET /api/leads/export` | New. CSV of leads with the same filters as #1 (tier, stage, q, simulated, source). Columns: name, phone, wants (bhk + location), project, budget, sources, tier, score, stage, why (whyHot or junk reason), created. Capped at 5,000 rows. | Leads: Export CSV |
| 3 | `GET/PATCH /api/workspace` | Backup window becomes a stored setting: new single-row model `WorkspaceSetting { id = "default", escalationMinutes Int? }`. `GET` returns the stored value or the env default. `PATCH { escalationMinutes }` (integer 1–120) saves it. `escalationService` reads the stored value (short in-process cache) instead of `env.ESCALATION_MINUTES`. Needs a Prisma migration on Neon. | Team: "Backup gets the lead after" select; Queue explainer text |
| 4 | `GET /api/reps` | Add `ackedToday` and `medianAckMinutesToday` (since local midnight, Asia/Kolkata). | Queue: "Called today" panel |
| 5 | `GET /api/ack/:token` | Add the buyer's `bhk`, `location`, `budget`, `timelineMonths`, and the escalation's `createdAt`. | Rep phone page: Wants / Budget / Buying / time left |
| 6 | Web proxy routes | `apps/web/src/app/api/admin/leads/export/route.ts` (streams the CSV) and `.../files/[id]/download/route.ts`. Extend the leads proxy's allowed params with `source`. | Export button, Download links |

Previous/Next paging on Leads: the API stays cursor-based; the page keeps a stack of cursors it has visited, so
Previous re-requests the earlier cursor. `total` from #1 gives "1–10 of N".

## UI: what each page shows (B)

Shared shell: sidebar (logo, New lead, Work: Overview, Call queue with live count, Leads, Pipeline; Setup:
Uploads, WhatsApp agent, Team & routing, Settings; user at the bottom from the session, no role label), and a
top bar on every page: breadcrumb, search (submits to `/dashboard/leads?q=`), "Live" pill.

- **Overview:** scope switch (All / Real / Simulated); KPI strip; "Needs a call now" table (escalations);
  funnel bars; Sources table with junk % (from `junkBySource`); junk reasons list (`junkByReason`).
- **Call queue:** table (buyer, phone, why Hot, score, rep, time-left bar from createdAt→dueAt, Call, Mark called);
  "How the queue works" with the stored minutes; "Called today" per rep (#4).
- **Leads:** tier chips with counts, Source select (#1), Real/Simulated select, Export CSV (#2), dense table,
  "1–10 of N", Previous/Next.
- **Lead page:** left rail (tier, stage, rep, name, phone, score, Call, Mark called, details from real fields:
  wants, budget, project, sources and enquiry count, came in); right: Why Hot (or junk reason), score
  breakdown table (from the stored qualification signals), activity (events).
- **Pipeline:** 8 stage columns with counts and the newest leads per stage.
- **Uploads:** drop strip, last upload result (from the upload response, else the newest file's meta),
  past uploads table with Download (#6).
- **New lead:** two-column form card plus "Checks we run"; same `POST /api/leads` and validation as today.
- **WhatsApp agent:** status pill, number strip, rubric table (from `scoreLead` in `@chhaano/shared`), tiers,
  junk reasons.
- **Team & routing:** reps table, the 4 routing steps, backup minutes select (#3).
- **Settings:** left section nav (links to the pages that own each setting), connections, demo data note.
- **Profile:** name form, password form, account details, Log out (same server actions as today).
- **Rep confirm (`/ack/[token]`, public, phone):** B's phone card in the glass theme, fields from #5.

Each page keeps today's loading, empty and API-down states (in B's styling).

## Constraints

- Next.js 16 app router, Tailwind 4, the existing `dash.css` class system; restyle `dash.css` rather than adding
  a second system.
- API: Express + Prisma on Neon. Migrations via the direct (non-pooler) host; Wi-Fi DNS may block neon.tech.
- `pnpm` tests: `DB_TESTS` wipes users/leads in the one Neon DB; refill with `pnpm simulate`.
- Commits: phase-style messages, e.g. `feat(redesign-api): …`, `feat(redesign-ui): …`.

## Left to the builder

Exact component split, CSS class names, CSV escaping library choice (or a small hand-rolled escaper), and the
cache length for the stored escalation minutes (a few seconds is enough).
