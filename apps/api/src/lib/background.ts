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

/**
 * One queue per key (a lead's phone): the next save for a lead starts only after the last one is written.
 * The place in the queue is taken synchronously, before any await, so two requests that arrive together
 * can never both find the queue empty.
 */
const chains = new Map<string, Promise<void>>();

export interface Reservation {
  /** Resolves when every earlier holder of this key has released. */
  turn: Promise<void>;
  /** Hand the key on once `work` settles (at once without it). Only the first call counts. */
  release: (work?: Promise<unknown>) => void;
}

export function reserve(key: string): Reservation {
  const previous = chains.get(key) ?? Promise.resolve();
  let done!: () => void;
  const mine = new Promise<void>((resolve) => {
    done = resolve;
  });
  const tail = previous.then(() => mine);
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  let released = false;
  return {
    turn: previous,
    release(work) {
      if (released) return;
      released = true;
      if (work) void work.then(done, done);
      else done();
    },
  };
}

/** Run `work` alone for this key; the key is held until it settles. */
export async function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const slot = reserve(key);
  await slot.turn;
  const run = work();
  slot.release(run);
  return run;
}
