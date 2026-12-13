import { randomUUID } from "node:crypto";
import type { KippsContactPayload } from "@chhaano/shared";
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

/** fetch with Api-Key auth, a timeout, and backoff on 429 / 5xx / network errors. */
async function request<T>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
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
      if (attempt + 1 >= MAX_ATTEMPTS) throw new KippsError(`Kipps request failed: ${(err as Error).message}`);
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

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt + 1 < MAX_ATTEMPTS) {
      logger.warn({ status: res.status, attempt, url: new URL(url).pathname }, "kipps retry");
      await sleep(retryDelay(attempt, res));
      continue;
    }
    throw new KippsError(`Kipps ${res.status} on ${new URL(url).pathname}`, res.status, body);
  }
}

const api = (path: string) => new URL(path, env.KIPPS_BASE_URL).toString();

export const kipps = {
  isConfigured: () => Boolean(env.KIPPS_API_KEY),
  isTriageConfigured: () => Boolean(env.KIPPS_API_KEY && env.KIPPS_TRIAGE_WEBHOOK_URL),

  /** Free check: returns {"message": "Credentials are valid."} for a good key. */
  credentialTest: () => request<{ message: string }>(api("/tenant/credential-test/")),

  /** Upsert a Contact via the "Triage" workflow's API/Webhook trigger (matches on phone). */
  upsertContact: (payload: KippsContactPayload) => {
    if (!env.KIPPS_TRIAGE_WEBHOOK_URL) throw new KippsError("KIPPS_TRIAGE_WEBHOOK_URL is not set");
    return request<unknown>(env.KIPPS_TRIAGE_WEBHOOK_URL, { method: "POST", body: payload });
  },

  /**
   * Send an approved WhatsApp template (opener backup, rep card fallback).
   * UNVERIFIED body field names, taken from the n8n Kipps node notes. Confirm in the P1-6 test.
   */
  sendTemplate: (input: {
    to: string;
    templateName: string;
    languageCode?: string;
    bodyParams?: string[];
    conversationId?: string;
  }) => {
    if (!env.KIPPS_WHATSAPP_AGENT_ID) throw new KippsError("KIPPS_WHATSAPP_AGENT_ID is not set");
    return request<unknown>(api("/integrations/whatsapp-agent/send-template/"), {
      method: "POST",
      body: {
        whatsapp_agent_id: env.KIPPS_WHATSAPP_AGENT_ID,
        to: input.to,
        template_name: input.templateName,
        language_code: input.languageCode ?? "en",
        body_params: input.bodyParams ?? [],
        ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
      },
    });
  },

  /** Outbound voice call (no-reply fallback). room_name must be unique per call. Confirm in P0-5. */
  phoneCall: (toPhoneNumber: string) => {
    if (!env.KIPPS_VOICEBOT_ID) throw new KippsError("KIPPS_VOICEBOT_ID is not set");
    return request<unknown>(api("/speech/phone-call/"), {
      method: "POST",
      body: {
        voicebot: env.KIPPS_VOICEBOT_ID,
        to_phone_number: toPhoneNumber,
        room_name: `chhaano-${randomUUID()}`,
        call_origin: "outbound",
      },
    });
  },
};
