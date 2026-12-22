export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export type KippsOutcome =
  | "synced"
  | "skipped:junk"
  | "skipped:no_consent"
  | "skipped:not_configured"
  | "skipped:missing"
  | "failed";

export interface LeadSaved {
  leadId: string;
  phone: string;
  created: boolean;
  duplicate: boolean;
  enquiryCount: number;
  stage: string;
  junkReason: string | null;
  kipps: KippsOutcome;
}

export interface UploadSummary {
  file: string;
  rows: number;
  rejected: { row: number; reason: string }[];
  uniquePhones: number;
  duplicatesInFile: number;
  created: number;
  merged: number;
  junk: number;
  kippsQueued: number;
  /** The original file, kept private in Cloudinary. */
  fileId: string;
  fileStored: boolean;
}

export interface LeadRow {
  id: string;
  phone: string;
  firstName: string | null;
  project: string | null;
  location: string | null;
  budget: string | null;
  bhk: string | null;
  stage: string;
  tier: string | null;
  leadScore: number | null;
  whyHot: string | null;
  visitSlotText: string | null;
  enquiryCount: number;
  sources: string[];
  junkReason: string | null;
  isSimulated: boolean;
  createdAt: string;
}

/** One page of GET /api/leads; `total` counts every match for the same filters. */
export interface LeadsPage {
  leads: LeadRow[];
  nextCursor: string | null;
  total: number;
}

export type Scope = "all" | "real" | "simulated";

export interface FunnelStats {
  scope: Scope;
  funnel: { key: string; label: string; value: number }[];
  tiers: Record<"HOT" | "WARM" | "COLD" | "UNKNOWN" | "JUNK" | "NEW", number>;
  /** Lead count per stage; stages with no leads are missing. */
  stages: Partial<Record<string, number>>;
  visitsBooked: number;
  optedOut: number;
  duplicatesMerged: number;
  junkBySource: { source: string; total: number; junk: number; hot: number }[];
  junkByReason: { reason: string; count: number }[];
  escalations: { pending: number; escalated: number; acked: number; medianAckMinutes: number | null };
  /** Site visits: booked → attended ("Pahunch gaya") → no-show → post-visit feedback. */
  visits: { booked: number; attended: number; noShow: number; feedback: { good: number; ok: number; bad: number } };
  /** Median seconds from enquiry to our first WhatsApp. */
  speedToLead: { medianSeconds: number | null; count: number };
  /** Riya's replies that were Kipps' error line in the last 30 minutes (agent LLM key or quota). */
  riya?: { failedReplies: number; lastErrorAt: string | null };
  updatedAt: string;
}

/** 42 → "42 s", 150 → "2.5 min", 7200 → "2 h". */
export function durationText(seconds: number | null | undefined): string {
  if (seconds == null) return "–";
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round((seconds / 60) * 10) / 10} min`;
  return `${Math.round((seconds / 3600) * 10) / 10} h`;
}

/** An open escalation: a Hot lead waiting on a rep's call (PENDING) or handed to the backup (ESCALATED). */
export interface EscalationRow {
  id: string;
  status: "PENDING" | "ESCALATED";
  dueAt: string;
  createdAt: string;
  rep: { name: string; isBackup: boolean };
  lead: { id: string; firstName: string | null; phone: string; leadScore: number | null; whyHot: string | null };
}

export interface RepRow {
  id: string;
  name: string;
  phone: string;
  isBackup: boolean;
  pending: number;
  acked: number;
  missed: number;
  medianAckMinutes: number | null;
  /** Calls since midnight IST. */
  ackedToday: number;
  medianAckMinutesToday: number | null;
}

export interface WorkspaceInfo {
  /** Backup window: the stored value, else the API's env default. */
  escalationMinutes: number;
  escalationMinutesSource: "stored" | "env";
  connections: { kipps: boolean; whatsappAgent: boolean; voice: boolean; storage: boolean };
}

export interface StoredFileView {
  id: string;
  purpose: string;
  fileName: string;
  bytes: number;
  stored: boolean;
  storageError: string | null;
  meta: { kind?: string; rows?: number; created?: number; merged?: number; junk?: number; rejected?: number } | null;
  createdAt: string;
}

export const TIER_LABEL: Record<string, string> = { HOT: "Hot", WARM: "Warm", COLD: "Cold", UNKNOWN: "No reply", JUNK: "Junk" };

export const STAGE_LABEL: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFYING: "Qualifying",
  HOT_HANDED_OFF: "With rep",
  VISIT_BOOKED: "Visit booked",
  WARM: "Nurture",
  COLD: "Re-score later",
  JUNK: "Junk",
  OPTOUT: "Opted out",
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly fields?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

const ERROR_TEXT: Record<string, string> = {
  invalid_phone: "That isn't a valid Indian mobile number. Check the digits and try again.",
  unauthorized: "You're logged out. Log in again to upload.",
  api_unreachable: "The Chhaano API isn't answering. Check that it's running.",
  file_required: "Choose a .csv or .xlsx file first.",
};

/** `base` defaults to the Express API; pass "" for this app's own routes (e.g. /api/admin/*). */
export async function apiFetch<T>(path: string, init: RequestInit = {}, base: string = API_URL): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, init);
  } catch {
    throw new ApiError(`Can't reach ${base || "the server"}. Is it running?`, 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code: string | undefined = body.error;
    const message = (code && ERROR_TEXT[code]) || body.message || `Request failed (${res.status}).`;
    throw new ApiError(message, res.status, code, body.issues);
  }
  return body as T;
}

/** "+919812345678" -> "+91 98123 45678" */
export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "Asha Rao" -> "AR", for avatars. */
export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?"
  );
}
