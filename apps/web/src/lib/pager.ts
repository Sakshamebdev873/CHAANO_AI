/**
 * Previous/Next over the API's cursor paging. The stack holds the cursor of every page visited
 * (null = the first page), so Previous re-requests the one before. A filter change starts over.
 */
export type PagerState = { stack: (string | null)[] };

const num = (n: number) => n.toLocaleString("en-IN");

export const pagerStart = (): PagerState => ({ stack: [null] });

export const pagerNext = (s: PagerState, cursor: string): PagerState => ({ stack: [...s.stack, cursor] });

export const pagerPrev = (s: PagerState): PagerState => (s.stack.length > 1 ? { stack: s.stack.slice(0, -1) } : s);

export const pagerCursor = (s: PagerState): string | null => s.stack.at(-1) ?? null;

export const pagerCanPrev = (s: PagerState): boolean => s.stack.length > 1;

/** "1–10 of 612"; "0 of 0" when nothing matches. */
export function pagerRange(s: PagerState, pageSize: number, shown: number, total: number): string {
  if (shown === 0) return `0 of ${num(total)}`;
  const first = (s.stack.length - 1) * pageSize + 1;
  return `${num(first)}–${num(first + shown - 1)} of ${num(total)}`;
}
