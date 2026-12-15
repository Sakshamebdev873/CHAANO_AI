"use client";

import { timeLeft } from "@/lib/time-left";
import { useNow } from "@/lib/use-poll";

/** Time the rep has left before the backup gets the lead; ticks on the rep's phone. */
export function TimeLeftBar({ createdAt, dueAt, escalated }: { createdAt: string; dueAt: string; escalated: boolean }) {
  const now = useNow();
  const t = timeLeft(createdAt, dueAt, now ?? Date.parse(createdAt));
  const late = escalated || t.late;
  return (
    <div>
      <span className={`text-[12.5px] ${late ? "dash-err" : "text-soft"}`}>{escalated ? "Sent to the backup rep" : now == null ? " " : t.text}</span>
      <span className={`dash-bar mt-1 ${late ? "late" : ""}`} aria-hidden>
        <i style={{ width: `${now == null && !escalated ? 0 : t.pct}%` }} />
      </span>
    </div>
  );
}
