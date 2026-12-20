import { detectDisqualifier, isStartText, type KippsContactBody, type KippsContactPayload } from "@chhaano/shared";
import { env } from "../env.js";
import { logger } from "./logger.js";

export class KippsError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "KippsError";
  }
}

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryDelay(attempt: number, res?: Response): number {
  const retryAfter = res?.headers.get("retry-after");
  if (retryAfter && !Number.isNaN(Number(retryAfter))) return Math.min(Number(retryAfter) * 1000, 30_000);
  return Math.min(500 * 2 ** attempt, 8_000) + Math.floor(Math.random() * 250);
}

/** The request never reached Kipps (DNS, refused): safe to send again, even a paid one. */
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);
const neverLeft = (err: unknown) => NOT_SENT.has(String((err as { cause?: { code?: unknown } })?.cause?.code ?? ""));

/**
 * fetch with Api-Key auth, a timeout, and backoff on 429 / 5xx / network errors.
 * `once`: a paid send (WhatsApp template, phone call, workflow run). After a timeout or a 5xx Kipps may
 * already have sent it, so it is retried only on 429 or when the request never left this machine.
 */
async function request<T>(url: string, init: { method?: string; body?: unknown; once?: boolean } = {}): Promise<T> {
  if (!env.KIPPS_API_KEY) throw new KippsError("KIPPS_API_KEY is not set");

  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined;
    try {
      res = await fetch(url, {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Api-Key ${env.KIPPS_API_KEY}`,
          Accept: "application/json",
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt + 1 >= MAX_ATTEMPTS || (init.once && !neverLeft(err))) throw new KippsError(`Kipps request failed: ${(err as Error).message}`);
      await sleep(retryDelay(attempt));
      continue;
    }

    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* keep raw text */
    }

    if (res.ok) return body as T;

    const retryable = res.status === 429 || (res.status >= 500 && !init.once);
    if (retryable && attempt + 1 < MAX_ATTEMPTS) {
      logger.warn({ status: res.status, attempt, url: new URL(url).pathname }, "kipps retry");
      await sleep(retryDelay(attempt, res));
      continue;
    }
    throw new KippsError(`Kipps ${res.status} on ${new URL(url).pathname}`, res.status, body);
  }
}

const api = (path: string) => new URL(path, env.KIPPS_BASE_URL).toString();

export interface KippsWhatsappTemplate {
  name: string;
  status: string;
  language?: string;
  category?: string;
  components?: unknown[];
}

export interface KippsMessageStatus {
  messageId: string;
  status: string;
  error: { code: number | null; title: string } | null;
}

/** Kipps keeps Meta's error as a JSON string: '[{"code": 131042, "title": "...", ...}]'. */
export function metaError(raw: unknown): KippsMessageStatus["error"] {
  if (raw == null || raw === "") return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    if (first && typeof first === "object") {
      const code = Number((first as { code?: unknown }).code);
      return { code: Number.isFinite(code) ? code : null, title: String((first as { title?: unknown }).title ?? (first as { message?: unknown }).message ?? "") };
    }
  } catch {
    /* not JSON: keep the text */
  }
  return { code: null, title: String(raw).slice(0, 200) };
}

/** "2026-12-14T18:07:55.179871" (UTC, no zone, as Kipps writes it) → Date. A string with a zone keeps it. */
export function kippsTime(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw) return null;
  const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}Z`);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

const TEMPLATE_CACHE_MS = 5 * 60_000;
let templateCache: { agentId: string; at: number; list: KippsWhatsappTemplate[] } | null = null;

/** The agent's WhatsApp templates with Meta status, cached 5 min (a send needs each one's components). */
async function whatsappTemplates(agentId: string): Promise<KippsWhatsappTemplate[]> {
  if (templateCache && templateCache.agentId === agentId && Date.now() - templateCache.at < TEMPLATE_CACHE_MS) return templateCache.list;
  const url = new URL(api("/integrations/get-whatsapp-templates/"));
  url.searchParams.set("whatsapp_agent_id", agentId);
  const res = await request<unknown>(url.toString());
  const list = Array.isArray(res) ? (res as KippsWhatsappTemplate[]) : [];
  templateCache = { agentId, at: Date.now(), list };
  return list;
}

const CONTACTS = "/api/v1/contacts/contacts/";
/** bulk_upload_text takes at most 100,000 chars; stay under it. */
const BULK_MAX_CHARS = 90_000;

export interface KippsOrganization {
  id: string;
  name: string;
  available_credits: string;
  plan_name?: string;
  whatsapp_integration_allowed?: boolean;
  timezone?: string;
}

export interface KippsContact {
  id: string;
  phone_number: string;
  first_name?: string | null;
  custom_fields?: Record<string, unknown>;
  /** Kipps returns tag objects; older rows may hold bare names. */
  tags?: Array<{ name?: string | null } | string> | null;
}

export interface BulkUpsertResult {
  total_rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: Record<string, unknown>[];
}

export type UpsertResult = { action: "created" | "updated"; contactId?: string };

export interface KippsCustomField {
  id: string;
  name: string;
  type: string;
  options?: string[] | null;
}

/** One lead inside a Kipps campaign: where the Lead Qualification result lives. */
export interface KippsCampaignLead {
  uuid: string;
  phone_number?: string | null;
  lead_status?: string | null;
  lead_status_params?: Record<string, unknown> | null;
  status?: string | null;
  workflow_status?: string | null;
  last_executed_at?: string | null;
  contact?: KippsContact | null;
}

interface Page<T> {
  count?: number;
  next?: string | null;
  results: T[];
}

/** Some Kipps list endpoints page their results, some return a bare array. */
const rows = <T>(body: Page<T> | T[]): T[] => (Array.isArray(body) ? body : (body.results ?? []));

const digits = (phone: string) => phone.replace(/\D/g, "");

/** Kipps may store a number with or without the +91, so compare digits, then the last 10. */
export function samePhone(a: string, b: string): boolean {
  const da = digits(a);
  const db = digits(b);
  if (da === db) return true;
  return da.length >= 10 && db.length >= 10 && da.slice(-10) === db.slice(-10);
}

async function findContactByPhone(phone: string): Promise<KippsContact | undefined> {
  const url = new URL(api(CONTACTS));
  url.searchParams.set("search", digits(phone).slice(-10));
  url.searchParams.set("page_size", "20");
  const page = await request<{ results: KippsContact[] }>(url.toString());
  return page.results.find((c) => samePhone(c.phone_number, phone));
}

async function patchContact(contact: KippsContact, body: KippsContactBody, dropTags: readonly string[] = []): Promise<UpsertResult> {
  // Keep the contact's original source; only refresh name, tags and fields. A PATCH replaces the tag
  // list, so keep the tags already on the contact (Riya's hot-lead, visit-booked, human-handoff, broker).
  const { phone_number: _phone, source: _source, ...patch } = body;
  if (patch.tags) {
    const kept = (contact.tags ?? []).map((t) => (typeof t === "string" ? t : t?.name)).filter((t): t is string => Boolean(t) && !dropTags.includes(t!));
    patch.tags = [...new Set([...patch.tags, ...kept])];
  }
  await request<unknown>(api(`${CONTACTS}${contact.id}/`), { method: "PATCH", body: patch });
  return { action: "updated", contactId: contact.id };
}

function csvCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV texts for bulk_upload_text, each under the endpoint's size cap. Columns:
 * phone_number, first_name, tags (";"-separated), then one per custom field.
 */
export function toContactsCsvChunks(rows: readonly KippsContactBody[], maxChars = BULK_MAX_CHARS): string[] {
  const fieldNames = [...new Set(rows.flatMap((r) => Object.keys(r.custom_fields)))];
  const header = ["phone_number", "first_name", "tags", ...fieldNames].join(",");
  const lines = rows.map((r) =>
    [
      r.phone_number,
      r.first_name,
      (r.tags ?? []).join(";"),
      ...fieldNames.map((f) => r.custom_fields[f as keyof typeof r.custom_fields]),
    ]
      .map(csvCell)
      .join(","),
  );

  const chunks: string[] = [];
  let current: string[] = [];
  let size = header.length;
  for (const line of lines) {
    if (current.length > 0 && size + 1 + line.length > maxChars) {
      chunks.push([header, ...current].join("\n"));
      current = [];
      size = header.length;
    }
    current.push(line);
    size += 1 + line.length;
  }
  if (current.length > 0) chunks.push([header, ...current].join("\n"));
  return chunks;
}

/** A buyer's WhatsApp message that means "stop messaging me". A quick-reply tap arrives as "Button: STOP". */
export function isStopMessage(content: unknown): boolean {
  const text = String(content ?? "").replace(/^\s*button:\s*/i, "").trim();
  return detectDisqualifier(text) === "optout";
}

/** The buyer opts back in after a STOP, the way WhatsApp senders usually offer it: "START" (or "UNSTOP"). */
export function isStartMessage(content: unknown): boolean {
  return isStartText(content);
}

/**
 * Riya's fixed handoff sentence, "Main hamare property expert ko jod rahi hoon, woh isi chat mein jaldi
 * reply karenge." Kipps does not reliably run her notify_handoff function, so Express spots this line instead.
 */
export function isHandoffLine(content: unknown): boolean {
  const text = String(content ?? "").toLowerCase();
  // "jod rahi hoon" is the prompt's wording; the others are how the model rephrases it ("connect kar rahi hoon",
  // "transfer kar rahi hoon", "baat karwa rahi hoon", "connecting you"). Not the HOT line ("expert ... call
  // karenge") or the holding line after a handoff ("expert jaldi ... reply karenge"): those promise, not connect.
  const connecting =
    /\b(?:jod|connect\s+kar(?:wa|va)?|transfer\s+kar)\s+rah[ia]\s+h(?:oo|u)n\b/.test(text) ||
    /\bbaat\b.{0,40}?\bkar(?:wa|va)\s+rah[ia]\s+h(?:oo|u)n\b/.test(text) ||
    /\b(?:connecting|transferring)\s+you\b/.test(text);
  return connecting && /\b(?:expert|team|colleague|insaan|sales|person|executive|manager)\b/.test(text);
}

/**
 * The buyer asks for a person: "insaan se baat karni hai", "kisi human se connect karo", "talk to a real person",
 * "मुझे किसी इंसान से बात करनी है". Not when they say they don't want one ("insaan se baat nahi karni").
 */
export function asksForPerson(content: unknown): boolean {
  const text = String(content ?? "").toLowerCase().replace(/^\s*button:\s*/, "");
  const who =
    /\b(?:insaan|insan|human|real person|kisi (?:person|bande|banda|aadmi)|manager|sales (?:person|team|wale)|executive|agent)\b/.test(text) ||
    /(?:इंसान|इन्सान|व्यक्ति|मैनेजर)/.test(text);
  const talk = /\b(?:baat|talk|speak|connect|call|contact|milwa|milao|jodo|jod do)\b/.test(text) || /(?:बात|कॉल)/.test(text);
  const refused = /\b(?:nahi|nahin|nhi|mat|don'?t|do not|no need|zaroorat nahi)\b/.test(text) || /(?:नहीं|मत)/.test(text);
  return who && talk && !refused;
}

export interface KippsChatMessage {
  role: string;
  content: unknown;
  at: Date;
}

export interface KippsChat {
  /** Digits as Kipps keeps them, e.g. 919812345601 (sometimes with a +). */
  phone: string;
  manual: boolean;
  /** The last messages Kipps returns for this chat (about 10), oldest first. */
  messages: KippsChatMessage[];
}

/**
 * The buyer's own messages (role "user") among the last ones Kipps keeps for this phone on our WhatsApp
 * agent. Kipps' search is a substring match, so other numbers can come back too: keep only this one.
 */
async function buyerMessages(phone: string): Promise<Array<{ content: unknown; at: Date }>> {
  const agentId = env.KIPPS_WHATSAPP_AGENT_ID;
  if (!agentId) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
  const last10 = digits(phone).slice(-10);
  const url = new URL(api("/integrations/whatsapp-conversation-by-number/"));
  url.searchParams.set("agent", agentId);
  url.searchParams.set("search", last10);
  const res = await request<{ results?: Array<{ phone_number?: string; messages?: Array<Record<string, unknown>> }> }>(url.toString());
  const out: Array<{ content: unknown; at: Date }> = [];
  for (const c of res?.results ?? []) {
    if (!digits(String(c.phone_number ?? "")).endsWith(last10)) continue;
    for (const m of c.messages ?? []) {
      const at = m.role === "user" ? kippsTime(m.created_at) : null;
      if (at) out.push({ content: m.content, at });
    }
  }
  return out;
}

export const kipps = {
  isConfigured: () => Boolean(env.KIPPS_API_KEY),
  isTriageConfigured: () => Boolean(env.KIPPS_API_KEY && env.KIPPS_TRIAGE_WEBHOOK_URL),

  /** Free check: a good key lists the org, with its credits and plan. */
  credentialTest: () => request<KippsOrganization[]>(api("/tenant/organizations/")),

  listCustomFields: async (): Promise<KippsCustomField[]> => {
    const out: KippsCustomField[] = [];
    let url: string | null = api("/api/v1/contacts/custom-fields/");
    while (url) {
      const body: Page<KippsCustomField> | KippsCustomField[] = await request(url);
      out.push(...rows(body));
      url = Array.isArray(body) ? null : (body.next ?? null);
    }
    return out;
  },

  createCustomField: (def: { name: string; type: string; options?: readonly string[] }) =>
    request<KippsCustomField>(api("/api/v1/contacts/custom-fields/"), {
      method: "POST",
      body: { name: def.name, type: def.type, ...(def.options ? { options: [...def.options] } : {}) },
    }),

  /**
   * One page of a campaign's leads, with the Lead Qualification result (lead_status, lead_status_params).
   * Used as the backup read when the save_qualification API Function does not reach us.
   */
  listCampaignLeads: async (campaignId: string, opts: { leadStatus?: string; page?: number; pageSize?: number } = {}) => {
    const url = new URL(api("/campaign/leads/"));
    url.searchParams.set("campaign", campaignId);
    if (opts.leadStatus) url.searchParams.set("lead_status", opts.leadStatus);
    url.searchParams.set("page", String(opts.page ?? 1));
    url.searchParams.set("page_size", String(opts.pageSize ?? 100));
    const body = await request<Page<KippsCampaignLead> | KippsCampaignLead[]>(url.toString());
    return { leads: rows(body), hasMore: !Array.isArray(body) && Boolean(body.next) };
  },

  /**
   * Create or update one Contact through the Contacts REST API (no workflow, no WhatsApp).
   * Search by phone, then PATCH the match or POST a new one. If the POST loses a race
   * with another create (400), search once more and PATCH.
   */
  /** dropTags: tags to take off a contact that has them (a buyer who said STOP is no longer "hot-lead"). */
  upsertContact: async (body: KippsContactBody, dropTags: readonly string[] = []): Promise<UpsertResult> => {
    const existing = await findContactByPhone(body.phone_number);
    if (existing) return patchContact(existing, body, dropTags);
    try {
      await request<unknown>(api(CONTACTS), { method: "POST", body });
      return { action: "created" };
    } catch (err) {
      if (!(err instanceof KippsError) || err.status !== 400) throw err;
      const now = await findContactByPhone(body.phone_number);
      if (!now) throw err;
      return patchContact(now, body, dropTags);
    }
  },

  /** Upsert many contacts in as few calls as possible. Kipps matches on phone_number. */
  bulkUpsertContacts: async (rows: readonly KippsContactBody[]): Promise<BulkUpsertResult> => {
    const total: BulkUpsertResult = { total_rows: 0, created: 0, updated: 0, failed: 0, errors: [] };
    for (const csv_text of toContactsCsvChunks(rows)) {
      const r = await request<BulkUpsertResult>(api(`${CONTACTS}bulk_upload_text/`), {
        method: "POST",
        body: { csv_text },
      });
      total.total_rows += r.total_rows;
      total.created += r.created;
      total.updated += r.updated;
      total.failed += r.failed;
      total.errors.push(...r.errors);
    }
    return total;
  },

  /**
   * Push a lead into the "Triage" workflow's API/Webhook trigger. This starts the
   * WhatsApp qualification once that workflow exists, and is the backup route
   * for the contact when the REST upsert fails.
   */
  triggerWorkflow: (payload: KippsContactPayload) => {
    if (!env.KIPPS_TRIAGE_WEBHOOK_URL) throw new KippsError("KIPPS_TRIAGE_WEBHOOK_URL is not set");
    return request<unknown>(env.KIPPS_TRIAGE_WEBHOOK_URL, { method: "POST", body: payload, once: true });
  },

  /**
   * Send an approved WhatsApp template (opener backup, rep card fallback).
   * UNVERIFIED body field names, taken from the n8n Kipps node notes. Confirm in the P1-6 test.
   */
  sendTemplate: async (input: { to: string; templateName: string; bodyParams?: string[]; conversationId?: string }) => {
    const agentId = env.KIPPS_WHATSAPP_AGENT_ID;
    if (!agentId) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
    // The body the verified n8n Kipps node sends (n8n-nodes-kipps 1.1.0): the template's own components,
    // body values under parameters.body, the agent as agent_uuid. Kipps takes the language from the template.
    // body_params / language_code are ignored: Meta then gets 0 params (#132000). Checked live 14 Dec 2026.
    const template = (await whatsappTemplates(agentId)).find((t) => t.name === input.templateName);
    if (!template) throw new KippsError(`WhatsApp template "${input.templateName}" not found on the agent`);
    if (template.status !== "APPROVED") throw new KippsError(`WhatsApp template "${input.templateName}" is ${template.status}, not APPROVED`);
    const res = await request<{ result?: { message_id?: string | null } } | null>(api("/integrations/whatsapp-agent/send-template/"), {
      method: "POST",
      once: true,
      body: {
        to: input.to,
        template_name: template.name,
        template_components: template.components ?? [],
        parameters: { body: input.bodyParams ?? [] },
        agent_uuid: agentId,
        ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
      },
    });
    // "Accepted by Meta" only. Whether it reached the phone shows later in recentMessages().
    return { messageId: res?.result?.message_id ?? null };
  },

  /**
   * Delivery status of the last messages Kipps holds for one phone on our WhatsApp agent. Kipps returns
   * only the latest 10 per conversation, so check soon after sending. Status: sent, delivered, read or
   * delivery_failed (then error has Meta's code, e.g. 131042 = no payment method on the WhatsApp account).
   */
  recentMessages: async (phone: string): Promise<KippsMessageStatus[]> => {
    const agentId = env.KIPPS_WHATSAPP_AGENT_ID;
    if (!agentId) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
    const digits = phone.replace(/\D/g, "").slice(-10);
    const url = new URL(api("/integrations/whatsapp-conversation-by-number/"));
    url.searchParams.set("agent", agentId);
    url.searchParams.set("search", digits);
    const res = await request<{ results?: Array<{ phone_number?: string; messages?: Array<Record<string, unknown>> }> }>(url.toString());
    const out: KippsMessageStatus[] = [];
    for (const c of res?.results ?? []) {
      if (!String(c.phone_number ?? "").replace(/\D/g, "").endsWith(digits)) continue;
      for (const m of c.messages ?? []) {
        if (typeof m.message_id !== "string") continue;
        out.push({ messageId: m.message_id, status: String(m.delivery_status ?? ""), error: metaError(m.error_message) });
      }
    }
    return out;
  },

  /**
   * When the buyer last wrote to our WhatsApp agent (a message with role "user"), or null if never, among
   * the last messages Kipps returns. Kipps gives created_at in UTC without a zone.
   */
  lastBuyerMessageAt: async (phone: string): Promise<Date | null> => {
    let last: Date | null = null;
    for (const m of await buyerMessages(phone)) if (!last || m.at > last) last = m.at;
    return last;
  },

  /** The last messages (about 10) of one buyer's chat as plain text, oldest first. For the Rep Coach. */
  chatText: async (phone: string): Promise<{ role: string; text: string }[]> => {
    const agentId = env.KIPPS_WHATSAPP_AGENT_ID;
    if (!agentId) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
    const last10 = digits(phone).slice(-10);
    const url = new URL(api("/integrations/whatsapp-conversation-by-number/"));
    url.searchParams.set("agent", agentId);
    url.searchParams.set("search", last10);
    const res = await request<{ results?: Array<{ phone_number?: string; messages?: Array<Record<string, unknown>> }> }>(url.toString());
    return (res?.results ?? [])
      .filter((c) => digits(String(c.phone_number ?? "")).endsWith(last10))
      .flatMap((c) => c.messages ?? [])
      .flatMap((m) => {
        const at = kippsTime(m.created_at);
        return at && typeof m.content === "string" && m.content.trim() ? [{ role: String(m.role ?? ""), text: m.content.trim().slice(0, 600), at }] : [];
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map(({ role, text }) => ({ role, text }));
  },

  /**
   * Every chat on our WhatsApp agent with its last messages, newest chats first. One page holds many chats;
   * we stop after maxPages so a big inbox cannot make a worker tick slow.
   */
  recentChats: async (maxPages = 5): Promise<KippsChat[]> => {
    const agentId = env.KIPPS_WHATSAPP_AGENT_ID;
    if (!agentId) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
    const first = new URL(api("/integrations/whatsapp-conversation-by-number/"));
    first.searchParams.set("agent", agentId);
    let url: string | null = first.toString();
    const out: KippsChat[] = [];
    for (let page = 0; url && page < maxPages; page++) {
      const res: {
        next?: string | null;
        results?: Array<{ phone_number?: string; manual_reply_enabled?: boolean; messages?: Array<Record<string, unknown>> }>;
      } = await request(url);
      for (const c of res?.results ?? []) {
        const messages: KippsChatMessage[] = [];
        for (const m of c.messages ?? []) {
          const at = kippsTime(m.created_at);
          if (at) messages.push({ role: String(m.role ?? ""), content: m.content, at });
        }
        messages.sort((a, b) => a.at.getTime() - b.at.getTime());
        out.push({ phone: String(c.phone_number ?? ""), manual: Boolean(c.manual_reply_enabled), messages });
      }
      url = res?.next ?? null;
    }
    return out;
  },

  /**
   * When the buyer last told us to stop (the lead_opener's STOP button, or "STOP" / "mat bhejo" typed), or null.
   * Riya should save that as disqualifier "optout", but we check here too before any template or call goes out.
   */
  buyerStopAt: async (phone: string): Promise<Date | null> => {
    let last: Date | null = null;
    let started: Date | null = null;
    for (const m of await buyerMessages(phone)) {
      if (isStopMessage(m.content) && (!last || m.at > last)) last = m.at;
      if (isStartMessage(m.content) && (!started || m.at > started)) started = m.at;
    }
    // A "START" sent after the latest STOP lifts it.
    return last && started && started > last ? null : last;
  },

  /**
   * The time of the START that lifts a STOP, or null. `stoppedAt`: when the lead was closed. A START after it counts
   * even if they have written more since. Without it only the newest message counts: an older START may be from before the STOP.
   */
  buyerRestartAt: async (phone: string, stoppedAt?: Date): Promise<Date | null> => {
    const msgs = (await buyerMessages(phone)).sort((a, b) => b.at.getTime() - a.at.getTime());
    for (const m of stoppedAt ? msgs.filter((x) => x.at > stoppedAt) : msgs.slice(0, 1)) {
      if (isStopMessage(m.content)) return null;
      if (isStartMessage(m.content)) return m.at;
    }
    return null;
  },

  /**
   * Outbound voice call from the voicebot, the way the Kipps dashboard's "Get a call from agent" places it:
   * /speech/outbound-sip-call/ from Kipps' calling number (KIPPS_CALL_FROM). The older /speech/phone-call/
   * needs a number of our own on the account and returns 400 "Error creating phone call" on the Free plan.
   */
  phoneCall: (toPhoneNumber: string, participantName = "Chhaano") => {
    if (!env.KIPPS_VOICEBOT_ID) throw new KippsError("KIPPS_VOICEBOT_ID is not set");
    return request<{ message?: string; room_name?: string }>(api("/speech/outbound-sip-call/"), {
      method: "POST",
      once: true,
      body: {
        voicebot_id: env.KIPPS_VOICEBOT_ID,
        end_user_number: toPhoneNumber,
        did_number: env.KIPPS_CALL_FROM,
        participant_name: participantName,
      },
    });
  },
};
