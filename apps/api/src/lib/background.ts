import { logger } from "./logger.js";

/**
 * Work that runs after the HTTP response has gone (Kipps API Functions give up after ~5 sec, and every
 * Neon round trip is ~100 ms). Errors are logged, never thrown. Tests call drain() to wait for it.
 */
const pending = new Set<Promise<unknown>>();

export function track(work: Promise<unknown>, what: string): void {
  const p: Promise<unknown> = work
    .catch((err) => logger.error({ err, what }, "background work failed"))
    .finally(() => pending.delete(p));
  pending.add(p);
}

export async function drain(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
}

/** One chain per key (a lead's phone): the next save for a lead starts only after the last one is written. */
const chains = new Map<string, Promise<unknown>>();

export function afterPrevious(key: string): Promise<unknown> {
  return chains.get(key) ?? Promise.resolve();
}

export function chain(key: string, work: Promise<unknown>): void {
  const settled = work.catch(() => undefined);
  chains.set(key, settled);
  void settled.then(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
}
