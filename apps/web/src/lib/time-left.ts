/**
 * How far an escalation is through its window (createdAt → dueAt), for the queue's bar and the rep's page.
 * pct is time elapsed, 0–100.
 */
export function timeLeft(createdAt: string, dueAt: string, now: number): { pct: number; text: string; late: boolean } {
  const start = Date.parse(createdAt);
  const due = Date.parse(dueAt);
  const span = Math.max(due - start, 1);
  const pct = Math.round(Math.min(Math.max((now - start) / span, 0), 1) * 100);
  const remaining = (due - now) / 60_000;
  if (remaining > 0) return { pct, text: `${Math.ceil(remaining)} min left`, late: false };
  return { pct: 100, text: `${Math.max(1, Math.floor(-remaining))} min late`, late: true };
}
