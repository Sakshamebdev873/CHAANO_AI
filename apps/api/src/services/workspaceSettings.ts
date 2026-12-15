import { env } from "../env.js";
import { prisma } from "../lib/prisma.js";

/**
 * Settings the dashboard can change, kept in one WorkspaceSetting row ("default").
 * The backup window falls back to env ESCALATION_MINUTES until someone saves a value.
 * Read on every escalation, so it is cached in-process for a few seconds.
 */

const ID = "default";
const CACHE_MS = 5_000;
let cached: { stored: number | null; at: number } | undefined;

async function storedMinutes(): Promise<number | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.stored;
  const row = await prisma.workspaceSetting.findUnique({ where: { id: ID } });
  cached = { stored: row?.escalationMinutes ?? null, at: Date.now() };
  return cached.stored;
}

/** Drop the cached value (after a save, and between tests). */
export function forgetEscalationMinutes(): void {
  cached = undefined;
}

export async function getEscalationSetting(): Promise<{ minutes: number; source: "stored" | "env" }> {
  const stored = await storedMinutes();
  return stored === null ? { minutes: env.ESCALATION_MINUTES, source: "env" } : { minutes: stored, source: "stored" };
}

export async function getEscalationMinutes(): Promise<number> {
  return (await getEscalationSetting()).minutes;
}

export async function setEscalationMinutes(n: number): Promise<number> {
  const row = await prisma.workspaceSetting.upsert({ where: { id: ID }, create: { id: ID, escalationMinutes: n }, update: { escalationMinutes: n } });
  forgetEscalationMinutes();
  return row.escalationMinutes ?? n;
}
