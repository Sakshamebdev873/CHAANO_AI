/** When the buyer means to buy, from the agent's timelineMonths: "This month" for 0–1, else "In N months"; null when unknown. */
export function buyingText(months: number | null): string | null {
  if (months == null) return null;
  return months <= 1 ? "This month" : `In ${months} months`;
}
