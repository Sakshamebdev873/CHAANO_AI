/** India has no daylight saving: IST is UTC+5:30 all year. */
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** The instant of 00:00 Asia/Kolkata on `now`'s IST date. "Today" on the dashboard starts here. */
export function istDayStart(now: Date): Date {
  const local = now.getTime() + IST_OFFSET_MS;
  return new Date(local - (((local % DAY_MS) + DAY_MS) % DAY_MS) - IST_OFFSET_MS);
}

/**
 * Buyers are only called between `startHour` and `endHour` IST (default 9 am–9 pm, the TRAI calling window).
 * Null when a call may go now; otherwise the next instant one may (startHour IST, today or tomorrow).
 */
export function callWindowOpensAt(now: Date, startHour: number, endHour: number): Date | null {
  const dayStart = istDayStart(now).getTime();
  const hour = (now.getTime() - dayStart) / 3_600_000;
  if (hour >= startHour && hour < endHour) return null;
  const opens = dayStart + startHour * 3_600_000;
  return new Date(hour < startHour ? opens : opens + DAY_MS);
}
