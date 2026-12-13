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
}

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
  unauthorized: "The dashboard password is wrong.",
  file_required: "Choose a .csv or .xlsx file first.",
};

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new ApiError(`Can't reach the Chhaano API at ${API_URL}. Is it running?`, 0);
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
