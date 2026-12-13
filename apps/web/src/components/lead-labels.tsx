import { TIER_LABEL } from "@/lib/api";

/** Plain words for junk reasons (pre-check codes and the agent's disqualifiers). */
export const JUNK_TEXT: Record<string, string> = {
  fake_number: "Fake number (9999999999…)",
  invalid_phone: "Not a valid number",
  not_mobile: "Landline",
  test_entry: "Test entry",
  "agent:broker": "Broker / channel partner",
  "agent:rent": "Wants to rent",
  "agent:commercial": "Wants commercial",
  "agent:other_city": "Wrong city",
  "agent:student": "Student",
  "agent:job_seeker": "Job seeker",
  "agent:competitor": "Competitor",
  "agent:optout": "Said STOP",
};

export function TierBadge({ tier }: { tier: string | null }) {
  if (!tier) return <span className="text-faint">New</span>;
  const style =
    tier === "HOT"
      ? "bg-ink text-paper"
      : tier === "WARM"
        ? "border border-ink"
        : tier === "JUNK"
          ? "border border-stop/40 text-stop"
          : "border border-line text-soft";
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>{TIER_LABEL[tier] ?? tier}</span>;
}
