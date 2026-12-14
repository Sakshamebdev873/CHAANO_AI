import { romanizeHindi } from "./hindi";

/**
 * The shape of a lead inside Kipps Contacts (REST API, /api/v1/contacts/).
 * Field names here must match the custom fields that `pnpm kipps:setup` creates.
 */

export const KIPPS_TIERS = ["Hot", "Warm", "Cold", "Unknown", "Junk"] as const;
export const KIPPS_STAGES = ["new", "contacted", "qualifying", "hot_handed_off", "visit_booked", "warm", "cold", "junk", "optout"] as const;

export type KippsFieldType = "text" | "number" | "date" | "boolean" | "single_select" | "multi_select";

export interface KippsFieldDef {
  name: string;
  type: KippsFieldType;
  options?: readonly string[];
}

/** Custom fields Chhaano keeps on every Kipps contact. */
export const KIPPS_CUSTOM_FIELDS = [
  { name: "lead_score", type: "number" },
  { name: "tier", type: "single_select", options: KIPPS_TIERS },
  { name: "budget", type: "number" },
  { name: "bhk", type: "text" },
  { name: "locality", type: "text" },
  { name: "visit_slot", type: "text" },
  { name: "enquiry_count", type: "number" },
  { name: "why_hot", type: "text" },
  { name: "stage", type: "single_select", options: KIPPS_STAGES },
  { name: "project", type: "text" },
  { name: "lead_sources", type: "text" },
] as const satisfies readonly KippsFieldDef[];

export type KippsCustomFieldName = (typeof KIPPS_CUSTOM_FIELDS)[number]["name"];
export type KippsCustomFields = Partial<Record<KippsCustomFieldName, string | number>>;

/** Tag on every contact Chhaano creates, so ours are easy to filter in Kipps. */
export const KIPPS_CONTACT_TAG = "chhaano";

export type KippsContactSource = "CSV" | "META_ADS" | "MANUAL" | "WORKFLOW_WEBHOOK";

/** Body for POST/PATCH /api/v1/contacts/contacts/ (ContactCreateUpdateRequest). */
export interface KippsContactBody {
  phone_number: string;
  first_name?: string;
  source?: KippsContactSource;
  tags?: string[];
  custom_fields: KippsCustomFields;
}

/** Map a Chhaano lead source onto the Kipps `source` enum. */
export function toKippsSource(source: string | undefined): KippsContactSource {
  switch (source) {
    case "csv":
    case "excel":
      return "CSV";
    case "meta":
      return "META_ADS";
    default:
      return "MANUAL";
  }
}

const UNIT: Record<string, number> = {
  cr: 1e7,
  crore: 1e7,
  crores: 1e7,
  l: 1e5,
  lac: 1e5,
  lacs: 1e5,
  lakh: 1e5,
  lakhs: 1e5,
  k: 1e3,
};

/**
 * Turn a free-text budget ("80L", "1.2 Cr", "90 lakh", "75,00,000", "60-80L", "80 lakh – 1 crore")
 * into rupees; Devanagari ("डेढ़ करोड़", "अस्सी लाख") and "dedh crore" work too. A range gives its upper end. Returns undefined when there is no number to read.
 */
export function parseBudgetInr(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const text = romanizeHindi(raw).replace(/₹|rs\.?|inr/g, "").replace(/,/g, "").trim();
  const last = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|l|k)?(?![a-z])/g)].at(-1);
  if (!last) return undefined;

  // In "60-80L" the unit on the last number covers the whole range.
  const unit = last[2] ? (UNIT[last[2]] ?? 1) : 1;
  const value = Number(last[1]) * unit;
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}
