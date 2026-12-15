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

/** Tier pill (layout B): Hot solid, Warm outlined, Junk coral, the rest muted. No tier yet reads "New". */
export function TierBadge({ tier }: { tier: string | null }) {
  if (!tier) return <span className="dash-t">New</span>;
  return <span className={`dash-t dash-t-${tier}`}>{TIER_LABEL[tier] ?? tier}</span>;
}

/** Why a lead is where it is: the Hot reason, or the junk reason in plain words. */
export function whyText(lead: { tier: string | null; whyHot: string | null; junkReason: string | null }): string {
  if (lead.junkReason && (lead.tier === "JUNK" || !lead.whyHot)) return JUNK_TEXT[lead.junkReason] ?? lead.junkReason;
  return lead.whyHot ?? "";
}
