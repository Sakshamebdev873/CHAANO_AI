/** Choices for "Backup gets the lead after"; a stored value outside them is added so the select can show it. */
const STANDARD = [5, 10, 15, 20, 30, 45, 60];

export function backupOptions(current: number): number[] {
  return STANDARD.includes(current) ? STANDARD : [...STANDARD, current].sort((a, b) => a - b);
}

/** Whole minutes from 1 to 120 (what PATCH /api/workspace accepts), else null. */
export function parseBackupMinutes(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 120 ? n : null;
}
