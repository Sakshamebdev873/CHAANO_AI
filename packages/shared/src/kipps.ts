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
  crs: 1e7,
  karod: 1e7,
  karor: 1e7,
  karore: 1e7,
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
  const text = romanizeHindi(raw).replace(/₹|\brs\.?(?=\s|\d|$)|\binr\b/g, "").replace(/,/g, "").trim();
  const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(crores?|crs?|karore?|karod|lakhs?|lacs?|lac|l|k)?(?![a-z])/g)];
  if (nums.length === 0) return undefined;

  // The last amount with a unit wins, so "80 lakh, 3 BHK" or "80 lakh till dec 2025" reads 80 lakh.
  // In "60-80L" the unit on the last number covers the whole range.
  const withUnit = nums.filter((m) => m[2]);
  let value: number;
  if (withUnit.length > 0) {
    const last = withUnit.at(-1)!;
    value = Number(last[1]) * (UNIT[last[2]!] ?? 1);
    // "1 crore 20 lakh" is one amount: a lakh part right after a crore part adds to it.
    const prev = withUnit.at(-2);
    const between = prev ? text.slice(prev.index + prev[0].length, last.index) : "";
    if (prev && UNIT[prev[2]!] === 1e7 && UNIT[last[2]!] === 1e5 && Number(last[1]) < 100 && /^\s*(and|aur|\+)?\s*$/.test(between)) {
      value += Number(prev[1]) * 1e7;
    }
  } else {
    // A bare "90" or "80-90" answering a budget question means lakhs; "7500000" is already rupees.
    const n = Number(nums.at(-1)![1]);
    value = n >= 10 && n < 1000 ? n * 1e5 : n;
  }
  // Over ₹100 Cr is a typo or a joke, not a home buyer.
  return Number.isFinite(value) && value > 0 && value <= 1e9 ? Math.round(value) : undefined;
}
