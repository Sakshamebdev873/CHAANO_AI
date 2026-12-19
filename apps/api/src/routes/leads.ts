import { junkPrecheck, leadInputSchema, type LeadParsed } from "@chhaano/shared";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client.js";
import { toCsv } from "../lib/csv.js";
import { mapLimit } from "../lib/mapLimit.js";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";
import { storeFile } from "../services/fileService.js";
import { enqueueKippsSync, syncLeadToKipps } from "../services/kippsSync.js";
import { type LeadGroup, upsertLeadGroup } from "../services/leadService.js";
import { isTruthy, parseLeadFile } from "../services/upload.js";
import { buildCoach } from "../services/coachService.js";
import { buildProofPack } from "../services/proofService.js";

export const leadsRouter = Router();

const formLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
/** Each press is a paid LLM call. */
const coachLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

/**
 * One lead from the intake form. Judges fill this live, so it waits for the Kipps sync.
 * Server-only: the form posts through the dashboard's login-checked /api/admin/leads proxy, so a stranger
 * can't submit any number with consent ticked and start a paid WhatsApp flow.
 */
leadsRouter.post("/api/leads", requireServer, formLimiter, async (req, res) => {
  const input = leadInputSchema.parse(req.body);
  const junk = junkPrecheck({ phone: input.phone, firstName: input.firstName });
  if (junk.isJunk && !junk.e164) {
    res.status(422).json({ error: "invalid_phone", message: "That doesn't look like a valid Indian mobile number." });
    return;
  }

  const { lead, created } = await upsertLeadGroup({
    e164: junk.e164 as string,
    inputs: [input],
    raws: [req.body],
    ...(junk.isJunk ? { junkReason: junk.reason } : {}),
  });
  const kipps = await syncLeadToKipps(lead.id);

  res.status(created ? 201 : 200).json({
    leadId: lead.id,
    phone: lead.phone,
    created,
    duplicate: !created,
    enquiryCount: lead.enquiryCount,
    stage: lead.stage,
    junkReason: lead.junkReason,
    kipps,
  });
});

const uploadFieldsSchema = z.object({
  consent: z.string().optional(),
  consentSource: z.string().trim().max(120).optional(),
  source: z.string().trim().toLowerCase().max(40).optional(),
});

/** Broker's Excel/CSV. Dedupes inside the file first, then against the DB. */
leadsRouter.post("/api/leads/upload", requireServer, upload.single("file"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "file_required", message: "Attach a .csv or .xlsx file as `file`." });
    return;
  }
  const fields = uploadFieldsSchema.parse(req.body ?? {});
  // Read it first: a file we can't use is not kept, and does not show up as an upload with no numbers.
  const { kind, rows } = await parseLeadFile(req.file.buffer, req.file.originalname);
  // Keep the original file in Cloudinary (private). Runs alongside the import; never blocks it.
  const stored = storeFile(req.file.buffer, { purpose: "lead_upload", fileName: req.file.originalname, mimeType: req.file.mimetype });
  stored.catch(() => undefined); // an import error below must not leave this promise unhandled
  const fileConsent = isTruthy(fields.consent);

  const rejected: { row: number; reason: string }[] = [];
  const groups = new Map<string, LeadGroup>();

  rows.forEach((raw, i) => {
    const rowNumber = i + 2; // header is row 1
    const parsed = leadInputSchema.safeParse({
      ...raw,
      source: raw.source ?? fields.source ?? kind,
      consent: fileConsent || isTruthy(raw.consent),
      consentSource: fields.consentSource,
    });
    if (!parsed.success) {
      rejected.push({ row: rowNumber, reason: parsed.error.issues[0]?.message ?? "invalid row" });
      return;
    }
    const input: LeadParsed = parsed.data;
    const junk = junkPrecheck({ phone: input.phone, firstName: input.firstName });
    if (junk.isJunk && !junk.e164) {
      rejected.push({ row: rowNumber, reason: junk.reason });
      return;
    }
    const e164 = junk.e164 as string;
    const group = groups.get(e164) ?? { e164, inputs: [], raws: [] };
    group.inputs.push(input);
    group.raws.push(raw);
    if (junk.isJunk && !group.junkReason) group.junkReason = junk.reason;
    groups.set(e164, group);
  });

  const results = await mapLimit([...groups.values()], 8, (g) => upsertLeadGroup(g));
  // Only consenting, non-junk leads reach Kipps (syncLeadToKipps re-checks both).
  const toSync = results.filter((r) => r.lead.stage !== "JUNK" && r.lead.consentAt).map((r) => r.lead.id);
  enqueueKippsSync(toSync);

  const stats = {
    rows: rows.length,
    rejected: rejected.length,
    uniquePhones: groups.size,
    duplicatesInFile: rows.length - rejected.length - groups.size,
    created: results.filter((r) => r.created).length,
    merged: results.filter((r) => !r.created).length,
    junk: results.filter((r) => r.lead.stage === "JUNK").length,
    kippsQueued: toSync.length,
  };
  const file = await stored;
  await prisma.storedFile.update({ where: { id: file.id }, data: { meta: { kind, ...stats } } });

  res.json({
    file: req.file.originalname,
    fileId: file.id,
    fileStored: Boolean(file.storageKey),
    ...stats,
    rejected,
  });
});

const filterQuery = z.object({
  tier: z.enum(["HOT", "WARM", "COLD", "UNKNOWN", "JUNK"]).optional(),
  stage: z.enum(["NEW", "CONTACTED", "QUALIFYING", "HOT_HANDED_OFF", "VISIT_BOOKED", "WARM", "COLD", "JUNK", "OPTOUT"]).optional(),
  q: z.string().trim().max(80).optional(),
  simulated: z.enum(["true", "false"]).optional(),
  source: z.string().trim().toLowerCase().max(40).optional(),
});
const listQuery = filterQuery.extend({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

/** Search box → filter. Numbers are found however they are typed ("98220 55001"), and % or _ are plain characters. */
function searchWhere(q: string): Prisma.LeadWhereInput {
  const text = q.replace(/\s+/g, " ").replace(/[\\%_]/g, "\\$&");
  const digits = /^[+\d\s()-]+$/.test(q) ? q.replace(/\D/g, "").replace(/^0+/, "") : "";
  return { OR: [...(digits ? [{ phone: { contains: digits } }] : []), { firstName: { contains: text, mode: "insensitive" } }, { project: { contains: text, mode: "insensitive" } }] };
}

/** The same filters for the list, its total and the CSV export. */
export function leadListWhere(f: z.infer<typeof filterQuery>): Prisma.LeadWhereInput {
  const { tier, stage, q, simulated, source } = f;
  return {
    ...(tier ? { tier } : {}),
    ...(stage ? { stage } : {}),
    ...(simulated ? { isSimulated: simulated === "true" } : {}),
    ...(source ? { sources: { has: source } } : {}),
    ...(q ? searchWhere(q) : {}),
  };
}

leadsRouter.get("/api/leads", requireServer, async (req, res) => {
  const { limit, cursor, ...filters } = listQuery.parse(req.query);
  const where = leadListWhere(filters);
  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    prisma.lead.count({ where }),
  ]);
  const hasMore = leads.length > limit;
  const page = hasMore ? leads.slice(0, limit) : leads;
  res.json({ leads: page, nextCursor: hasMore ? page.at(-1)?.id : null, total });
});

const EXPORT_MAX = 5000;
const EXPORT_HEADER = ["Name", "Phone", "Wants", "Project", "Budget", "Sources", "Tier", "Score", "Stage", "Why", "Came in"];

/** CSV of the filtered leads, newest first, at most 5,000 rows. Registered before /api/leads/:id. */
leadsRouter.get("/api/leads/export", requireServer, async (req, res) => {
  const where = leadListWhere(filterQuery.parse(req.query));
  const leads = await prisma.lead.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: EXPORT_MAX });
  const rows = leads.map((l) => [
    l.firstName,
    l.phone,
    [l.bhk, l.location].filter(Boolean).join(" · "),
    l.project,
    l.budget,
    l.sources.join("; "),
    l.tier,
    l.leadScore,
    l.stage,
    l.whyHot ?? l.junkReason,
    l.createdAt.toISOString(),
  ]);
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="chhaano-leads-${day}.csv"`);
  res.send(toCsv(EXPORT_HEADER, rows));
});

/** CP Shield proof pack: timestamped first contact, consents and visit for one lead, with a SHA-256 to check it. */
leadsRouter.get("/api/leads/:id/proof", requireServer, async (req, res) => {
  const pack = await buildProofPack(String(req.params.id));
  if (!pack) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ pack });
});

/** Rep Coach: what to say to this buyer on the call. Saved on the timeline, so the page shows the last one. */
leadsRouter.post("/api/leads/:id/coach", requireServer, coachLimiter, async (req, res) => {
  const coach = await buildCoach(String(req.params.id));
  if (coach === "not_found") {
    res.status(404).json({ error: "not_found" });
    return;
  }
  if (coach === "optout" || coach === "junk") {
    res.status(409).json({ error: "do_not_call", message: coach === "optout" ? "This buyer said STOP. Don't call them." : "This lead is junk, so there is no call to prepare." });
    return;
  }
  res.json({ coach });
});

leadsRouter.get("/api/leads/:id", requireServer, async (req, res) => {
  const lead = await prisma.lead.findUnique({
    where: { id: req.params.id },
    include: {
      enquiries: { orderBy: { createdAt: "asc" } },
      qualifications: { orderBy: { createdAt: "desc" } },
      escalations: { orderBy: { createdAt: "desc" }, include: { rep: true } },
      events: { orderBy: { createdAt: "asc" }, take: 200 },
      consents: { orderBy: { at: "asc" } },
    },
  });
  if (!lead) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ lead });
});
