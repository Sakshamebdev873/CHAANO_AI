# Dashboard redesign B (real data only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild every signed-in page in option B's layout (sidebar + dense tables, dark glass theme), with every value on screen read from an API endpoint, adding the 6 API pieces B needs.

**Architecture:** API first (Express routes + one Prisma model), each change covered by a `DB_TESTS` supertest or a pure unit test. Then the web app: restyle `dash.css` to B, rebuild the shell, then the pages group by group, keeping today's data hooks (`usePoll`, `serverApi`) and states (loading, empty, API down).

**Tech Stack:** pnpm monorepo; `apps/api` Express 5 + Prisma (Neon Postgres) + vitest + supertest; `apps/web` Next.js 16 app router, React 19, Tailwind 4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-dashboard-redesign-b-design.md`. Visual reference: canvas https://claude.ai/artifact/WRjjirpERTiuXK41vGms2x, row B; the full markup of every page is `project/AppB.dc.html` on that canvas (read it with the artifacts `read_file` tool, slug `ee4d357f-4adb-4424-bdff-b0a6b9ec83e9`).

## Global Constraints

- No mock data: every number, row, name and status comes from an API response. Copy that explains the product (headings, help text) is fine.
- Theme tokens (verbatim): ground `#0b0b0d`, panel `#141416`, ink `#f2f1ee`, soft text `#a6a5a0`, label `#8a8984`, junk/late `#ff8f80`, live/connected `#9fe0b8`, borders `rgba(255,255,255,.06–.16)`. Fonts: Geist, Geist Mono, Instrument Serif italic (already loaded by `glassFonts`).
- Out of scope: `/login`, `/signup`, `/` (landing).
- Do not revert or commit the owner's uncommitted work in `apps/api/src/routes/escalations.ts`, `apps/api/src/lib/kipps.ts`, `apps/api/src/env.ts`, `apps/api/src/services/*`, `apps/api/src/scripts/_flow-test.ts`, `apps/web/src/lib/lead-detail.ts`. When a task edits one of these, stage only its own hunks: `git diff <file> > /tmp/full.patch`, cut the patch down to the task's hunks, `git apply --cached ours.patch` (no `git add -p`: interactive flags are unavailable).
- Commit messages: `feat(redesign-api): …` for Tasks 1–3, `feat(redesign-ui): …` for Tasks 4–10.
- DB tests: `DB_TESTS=1 pnpm --filter @chhaano/api test` wipes users and leads in the one Neon DB. After a DB test run, refill with `pnpm --filter @chhaano/api simulate`.
- Neon: Wi-Fi DNS can block `neon.tech` (use DNS 1.1.1.1 / 8.8.8.8). Run migrations against the direct (non-pooler) host by setting `DATABASE_URL` to it for that one command.

## Review Focus

1. CSV cells with commas, quotes, newlines, or a leading `=`, `+`, `-`, `@` (spreadsheet formula injection) must come out as one safe cell → Task 1 `toCsv` tests.
2. `PATCH /api/workspace` with `0`, `121`, `7.5`, `"abc"` or no body → 400 and the stored value unchanged → Task 2 test.
3. Changing the backup minutes changes only new escalations' `dueAt`; open ones keep theirs → Task 2 test.
4. "Called today" counts from midnight Asia/Kolkata, not UTC: an ack at 23:50 IST yesterday is not today → Task 3 `istDayStart` test.
5. Leads paging: Previous on the first page is disabled, and changing a filter resets to page 1 → Task 6 `pager` tests.

---

### Task 1: Leads list `source` + `total`, and CSV export

**Files:**
- Create: `apps/api/src/lib/csv.ts`, `apps/api/src/lib/csv.test.ts`, `apps/api/src/redesign.test.ts`
- Modify: `apps/api/src/routes/leads.ts:124-150`

**Interfaces:**
- Produces: `toCsv(header: string[], rows: (string | number | null | undefined)[][]): string` (CRLF line ends, UTF-8 BOM prefix so Excel reads ₹).
- Produces: `GET /api/leads` response `{ leads, nextCursor, total: number }`; query adds `source?: string` (lower-cased, max 40).
- Produces: `GET /api/leads/export` → `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="chhaano-leads-YYYY-MM-DD.csv"`, same filters minus `limit`/`cursor`, at most 5,000 rows, newest first. Columns exactly: `Name, Phone, Wants, Project, Budget, Sources, Tier, Score, Stage, Why, Came in` (Wants = `bhk · location`, Sources joined by `; `, Why = `whyHot ?? junkReason`, Came in = ISO timestamp).
- Must register `/api/leads/export` before `/api/leads/:id`.

- [ ] **Step 1: Failing unit tests in `csv.test.ts`** (no DB):
  `toCsv(["a"], [["x,y"]])` contains `"x,y"`; `[['say "hi"']]` → `"say ""hi"""`; `[["l1\nl2"]]` → `"l1\nl2"` quoted; `[["=SUM(A1)"]]` → `'=SUM(A1)` (leading apostrophe), same for `+`, `-`, `@`; `null`/`undefined` → empty cell; output starts with `﻿` and rows end `\r\n`.
- [ ] **Step 2:** `pnpm --filter @chhaano/api test csv` → FAIL (module missing).
- [ ] **Step 3:** Implement `toCsv` in `lib/csv.ts`. Extract `leadListWhere(q: { tier?, stage?, q?, simulated?, source? }): Prisma.LeadWhereInput` in `routes/leads.ts` (source → `{ sources: { has: source } }`), use it in both handlers; list handler adds `total = prisma.lead.count({ where })` in parallel.
- [ ] **Step 4:** Failing DB tests in `redesign.test.ts` (copy the `beforeEach` wipe from `app.test.ts`): create 3 leads via `POST /api/leads` with sources `99acres`, `99acres`, `magicbricks`; `GET /api/leads?source=99acres&limit=1` → 1 lead, `total: 2`, `nextCursor` set; second page with that cursor → `total` still 2; `GET /api/leads/export?source=magicbricks` → 200, `text/csv`, 2 lines (header + 1), header line equals the column list above.
- [ ] **Step 5:** `DB_TESTS=1 pnpm --filter @chhaano/api test redesign csv` → PASS. Then `pnpm --filter @chhaano/api typecheck`.
- [ ] **Step 6:** Commit `feat(redesign-api): leads source filter, total count and CSV export`.

### Task 2: Stored backup window (`WorkspaceSetting`)

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (new model), new migration under `apps/api/prisma/migrations/`
- Create: `apps/api/src/services/workspaceSettings.ts`
- Modify: `apps/api/src/services/escalationService.ts:15` and every `windowMs()` call, `apps/api/src/routes/workspace.ts:39-49`, `apps/api/src/worker.ts:51` (log the stored value), `apps/api/src/redesign.test.ts`

**Interfaces:**
- Produces model: `model WorkspaceSetting { id String @id @default("default")  escalationMinutes Int?  updatedAt DateTime @updatedAt }`.
- Produces: `getEscalationMinutes(): Promise<number>` (stored value, else `env.ESCALATION_MINUTES`; 5-second in-process cache) and `setEscalationMinutes(n: number): Promise<number>` (upserts row `default`, clears cache).
- Produces: `GET /api/workspace` → `{ escalationMinutes, escalationMinutesSource: "stored" | "env", connections }`; `PATCH /api/workspace` body `{ escalationMinutes: int 1–120 }` → 200 with the same shape as GET, else 400 `{ error: "invalid_body" }`. Guard: `requireServer`.

- [ ] **Step 1:** Add the model; run `pnpm --filter @chhaano/api exec prisma migrate dev --name workspace_setting` with `DATABASE_URL` set to the direct Neon host for that command. Expected: migration folder created, client generated.
- [ ] **Step 2: Failing DB tests** (add `prisma.workspaceSetting.deleteMany()` to the wipe): GET → `escalationMinutesSource: "env"`; PATCH `{escalationMinutes: 20}` → 200, `20`, `"stored"`, and GET returns 20; PATCH with `0`, `121`, `7.5`, `"abc"`, `{}` → each 400 and GET still 20; with 20 stored, a newly created escalation (use the same helper `flow.test.ts` uses to make a HOT lead escalate) has `dueAt − createdAt` = 20 min (±5 s), and an escalation created before the PATCH keeps its old `dueAt`.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement the service; make `windowMs` async (`(await getEscalationMinutes()) * 60_000`) and await it at each call site; add the PATCH route with a zod schema `z.object({ escalationMinutes: z.number().int().min(1).max(120) })`.
- [ ] **Step 5:** `DB_TESTS=1 pnpm --filter @chhaano/api test` (whole suite: the timer change touches `flow.test.ts` paths) → PASS; typecheck → clean.
- [ ] **Step 6:** Commit `feat(redesign-api): store the backup window and let the dashboard change it` (schema, migration, service, route, worker, tests).

### Task 3: Reps "today" numbers and richer ack view

**Files:**
- Create: `apps/api/src/lib/ist.ts`, `apps/api/src/lib/ist.test.ts`
- Modify: `apps/api/src/routes/workspace.ts:11-37`, `apps/api/src/routes/escalations.ts:31-45` (owner has WIP in this file: stage only this hunk), `apps/api/src/redesign.test.ts`

**Interfaces:**
- Produces: `istDayStart(now: Date): Date` (the instant of 00:00 Asia/Kolkata on `now`'s IST date; IST is UTC+5:30 year-round).
- Produces: each `/api/reps` row adds `ackedToday: number`, `medianAckMinutesToday: number | null` (acks with `ackedAt >= istDayStart(new Date())`).
- Produces: `/api/ack/:token` lead adds `bhk, location, budget, timelineMonths`; top level adds `createdAt`.

- [ ] **Step 1: Failing unit tests** in `ist.test.ts`: `istDayStart(new Date("2026-12-15T18:20:00Z"))` (23:50 IST, 15 Dec) → `2026-12-14T18:30:00.000Z`; `istDayStart(new Date("2026-12-15T18:40:00Z"))` (00:10 IST, 16 Dec) → `2026-12-15T18:30:00.000Z`.
- [ ] **Step 2: Failing DB tests:** one rep with one escalation acked now and one acked yesterday (set `ackedAt` directly with prisma) → `ackedToday: 1`, `acked: 2`; `GET /api/ack/<ackToken(id)>` (import `ackToken` from `escalationService`) includes `lead.bhk`, `lead.budget`, `createdAt`.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement. **Step 5:** Run → PASS; typecheck.
- [ ] **Step 6:** Commit `feat(redesign-api): reps' calls today and buyer details on the ack page` (stage only this task's hunk of `escalations.ts`).

### Task 4: Web data layer: types, proxies, pure helpers

**Files:**
- Modify: `apps/web/src/lib/api.ts` (types), `apps/web/src/app/api/admin/leads/route.ts` (allow `source`)
- Create: `apps/web/src/app/api/admin/leads/export/route.ts`, `apps/web/src/app/api/admin/files/[id]/download/route.ts`, `apps/web/src/lib/pager.ts`, `apps/web/src/lib/pager.test.ts`, `apps/web/src/lib/time-left.ts`, `apps/web/src/lib/time-left.test.ts`

**Interfaces:**
- Produces types: `RepRow` + `ackedToday: number; medianAckMinutesToday: number | null`; `WorkspaceInfo` + `escalationMinutesSource: "stored" | "env"`; `LeadsPage { leads: LeadRow[]; nextCursor: string | null; total: number }`.
- Produces: `pager` reducer `type PagerState = { stack: (string | null)[] }` with `pagerStart(): PagerState` (stack `[null]`), `pagerNext(s, cursor: string): PagerState`, `pagerPrev(s): PagerState`, `pagerCursor(s): string | null`, `pagerCanPrev(s): boolean`, `pagerRange(s, pageSize: number, shown: number, total: number): string` → `"1–10 of 612"` (en-IN digits; `"0 of 0"` when empty).
- Produces: `timeLeft(createdAt: string, dueAt: string, now: number): { pct: number; text: string; late: boolean }` (pct 0–100 elapsed; text `"6 min left"` / `"3 min late"`).
- Export and download proxies stream the API response through with its `Content-Type` and `Content-Disposition`, using `serverHeaders()`, and require a session like the other admin proxies (follow `proxyGet` in `lib/server-api.ts`; add a `proxyStream(request, path, allow)` there if it keeps the routes one line each).

- [ ] **Step 1: Failing tests:** `pagerCanPrev(pagerStart())` false; after `pagerNext(s,"c1")` true and `pagerCursor` `"c1"`; `pagerPrev` back to `null`; `pagerRange(start,10,10,612)` `"1–10 of 612"`, second page `"11–20 of 612"`, `(start,10,0,0)` `"0 of 0"`. `timeLeft` with created 0, due 15 min, now 9 min → `{pct:60, text:"6 min left", late:false}`; now 18 min → `{pct:100, text:"3 min late", late:true}`.
- [ ] **Step 2:** `pnpm --filter @chhaano/web test` → FAIL. **Step 3:** Implement. **Step 4:** PASS; `pnpm --filter @chhaano/web typecheck`.
- [ ] **Step 5:** Commit `feat(redesign-ui): data types, export/download proxies, pager and timer helpers`.

### Task 5: B theme and app shell

**Files:**
- Modify: `apps/web/src/app/(app)/dashboard/dash.css`, `apps/web/src/app/(app)/dashboard/layout.tsx`, `apps/web/src/components/app-sidebar.tsx`
- Create: `apps/web/src/components/top-bar.tsx`

**Interfaces:**
- Produces CSS classes used by every page task (B's names, `dash-` prefix kept): `dash-c` (panel), `dash-h1`, `dash-sub`, `dash-h2`, `dash-btn`, `dash-btn-pri`, `dash-tb` (dense table), `dash-bar` (progress), `dash-dl`, `dash-t dash-t-HOT|WARM|COLD|JUNK` (tier pill), `dash-in` (input). Keep existing class names that pages still use until their task replaces them; delete dead ones in Task 10.
- Produces: `<TopBar />` (client): breadcrumb from `usePathname()` (map in the component), search form that navigates to `/dashboard/leads?q=<text>`, "Live" pill.
- Sidebar: B's look; queue badge stays the live `/api/admin/escalations` count; user block shows the session name only (no role).

- [ ] **Step 1:** Restyle per AppB's `<helmet>` CSS (Global Constraints tokens; B's sizes: 14 px body, 232 px sidebar, 60 px top bar, 14 px panel radius).
- [ ] **Step 2:** `pnpm --filter @chhaano/web dev`, open `/dashboard`: sidebar, top bar, search to `/dashboard/leads?q=rohit` works; queue badge matches `GET /api/admin/escalations` length.
- [ ] **Step 3:** typecheck + lint clean. Commit `feat(redesign-ui): B shell, sidebar and top bar`.

### Task 6: Overview, Call queue, Leads

**Files:**
- Modify: `apps/web/src/components/overview-board.tsx`, `apps/web/src/components/call-queue.tsx`, `apps/web/src/components/leads-table.tsx`, `apps/web/src/app/(app)/dashboard/{page,queue/page,leads/page}.tsx`

**Interfaces:**
- Consumes: `FunnelStats` (`funnel`, `tiers`, `junkBySource`, `junkByReason`, `escalations`), `/api/admin/escalations`, `/api/reps` (`ackedToday`, `medianAckMinutesToday`), `/api/workspace` (`escalationMinutes`), `LeadsPage`, `pager*`, `timeLeft`.

- [ ] **Step 1: Overview** as AppB: scope switch, KPI strip, "Needs a call now" table, funnel bars, Sources table with junk % (`junk/total`, flagged ≥ 35 %), junk reasons via `JUNK_TEXT`.
- [ ] **Step 2: Call queue** as AppB: table with `timeLeft` bar, Call (`tel:`), Mark called (existing `MarkCalledButton`); explainer uses `escalationMinutes`; "Called today" from `ackedToday`/`medianAckMinutesToday`.
- [ ] **Step 3: Leads** as AppB: tier chips with counts, Source select (options from `stats.junkBySource[].source`), Real/Simulated select, Export link to `/api/admin/leads/export?<current filters>`, `?q=` read from the URL, table, `pagerRange`, Previous/Next; any filter change resets the pager to `pagerStart()`.
- [ ] **Step 4:** Add to `pager.test.ts`: a filter change (`pagerStart()` after `pagerNext`) gives `pagerCanPrev` false. Run web tests → PASS.
- [ ] **Step 5:** Dev server check against real data: Overview numbers equal `GET /api/admin/stats`; Export downloads a CSV whose row count equals `total` for the same filter (≤ 5,000).
- [ ] **Step 6:** typecheck + lint. Commit `feat(redesign-ui): overview, call queue and leads in B`.

### Task 7: Lead page and Pipeline

**Files:** Modify `apps/web/src/app/(app)/dashboard/leads/[id]/page.tsx`, `apps/web/src/components/pipeline-board.tsx`, `apps/web/src/app/(app)/dashboard/pipeline/page.tsx`.

- [ ] **Step 1: Lead page** as AppB: left rail (tier, stage, current rep from the newest open escalation, name, phone, score, Call, Mark called, details: wants, budget, project, sources + `enquiryCount`, came in); right: Why Hot / junk reason, score table from the newest qualification's `fields.signals`, activity from `events` via `EVENT_TEXT`/`eventDetail`. Rows with no value are left out, not shown as "–".
- [ ] **Step 2: Pipeline** as AppB: 8 columns, counts from `stats.stages`, newest 4 leads per stage (existing polling).
- [ ] **Step 3:** Dev check on a real HOT lead and a JUNK lead; typecheck + lint. Commit `feat(redesign-ui): lead page and pipeline in B`.

### Task 8: Uploads and New lead

**Files:** Modify `apps/web/src/app/(app)/dashboard/uploads/page.tsx`, `apps/web/src/components/upload-panel.tsx`, `apps/web/src/components/lead-intake.tsx`, `apps/web/src/app/(app)/intake/page.tsx`.

- [ ] **Step 1: Uploads** as AppB: drop strip; "Last upload" cells from the upload response, or on load from the newest file's `meta` (`rows`, `merged`, `junk`, `created`); past uploads table with Download → `/api/admin/files/<id>/download` (only when `stored`).
- [ ] **Step 2: New lead** as AppB: two-column form card + "Checks we run"; same schema, submit and error handling as today.
- [ ] **Step 3:** Dev check: upload a small CSV, numbers match the response; Download returns the file. typecheck + lint. Commit `feat(redesign-ui): uploads and new lead in B`.

### Task 9: WhatsApp agent, Team & routing, Settings, Profile

**Files:** Modify `apps/web/src/app/(app)/dashboard/{agent,team,settings,profile}/page.tsx`, `apps/web/src/app/(app)/dashboard/profile/profile-forms.tsx`. Create `apps/web/src/app/(app)/dashboard/team/backup-minutes.tsx` and `apps/web/src/app/(app)/dashboard/team/actions.ts`.

**Interfaces:**
- Produces: server action `saveBackupMinutes(prev: { error?: string; saved?: number }, form: FormData): Promise<{ error?: string; saved?: number }>` calling `serverPost("/api/workspace", { escalationMinutes }, "PATCH")` after `requireSession()`; `<BackupMinutes current={number} />` client select (options 5, 10, 15, 20, 30, 45, 60, plus `current` if not listed) that submits on change and shows "Saved" or the error.

- [ ] **Step 1: Agent** as AppB (status, number strip, rubric table from `scoreLead({}).signals`, tiers from `HOT_MIN`/`WARM_MIN`, junk reasons).
- [ ] **Step 2: Team** as AppB with `<BackupMinutes>`; the routing step text uses the live minutes.
- [ ] **Step 3: Settings** as AppB (section nav linking to Agent/Team/Profile, connections, demo data). **Profile** as AppB (no role label; email and joined from the API).
- [ ] **Step 4:** Dev check: change backup to 20 on Team → `GET /api/workspace` says 20, Queue explainer says 20; set it back to the previous value. typecheck + lint. Commit `feat(redesign-ui): agent, team (editable backup window), settings and profile in B`.

### Task 10: Rep confirm page, cleanup, full check

**Files:** Modify `apps/web/src/app/(app)/ack/[token]/page.tsx`, `apps/web/src/app/(app)/dashboard/dash.css` (remove unused classes).

- [ ] **Step 1: Ack page** as AppB's phone card in the glass theme (wrap in `glassFonts`; it has no dashboard layout): buyer name, phone `tel:` link, Wants (`bhk · location`), Budget, Buying (`timelineMonths` → "This month" when ≤ 1, else "In N months"), Site visit, time left from `timeLeft(createdAt, dueAt, now)`, the existing confirm form and its three states (pending, escalated, acked, invalid link). Leave a row out when its field is null.
- [ ] **Step 2:** Remove `dash.css` classes no file uses (`grep -r` each before deleting).
- [ ] **Step 3: Full check:** `pnpm -r typecheck`, `pnpm -r lint`, `pnpm -r test`, `DB_TESTS=1 pnpm --filter @chhaano/api test`, then `pnpm --filter @chhaano/api simulate` to refill. Walk every page in the dev server at 1440 px and 390 px wide; confirm no page shows a hard-coded figure (search the diff for digits in JSX text).
- [ ] **Step 4:** Commit `feat(redesign-ui): rep confirm page in B, remove old dashboard styles`.
