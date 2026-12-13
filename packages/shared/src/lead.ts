import { z } from "zod";

export const LEAD_SOURCES = ["form", "csv", "excel", "meta", "99acres", "magicbricks", "housing", "website", "other"] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === "" ? undefined : v));

/** One lead as it arrives from the intake form or one row of an upload. */
export const leadInputSchema = z.object({
  firstName: optionalText(80),
  phone: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1, "Phone is required")),
  project: optionalText(120),
  location: optionalText(120),
  budget: optionalText(60),
  bhk: optionalText(20),
  source: z.string().trim().toLowerCase().max(40).default("form"),
  message: optionalText(500),
  /** Opt-in tick-box. WhatsApp business-initiated messages need it. */
  consent: z.boolean().default(false),
  consentSource: optionalText(120),
});

export type LeadInput = z.input<typeof leadInputSchema>;
export type LeadParsed = z.output<typeof leadInputSchema>;

/** The payload Express POSTs to the Kipps "Triage" workflow's API/Webhook trigger. */
export interface KippsContactPayload {
  phone: string;
  first_name?: string;
  source: string;
  sources: string;
  project?: string;
  location?: string;
  budget_form?: string;
  bhk_form?: string;
  enquiry_count: number;
  stage: string;
  consent_source?: string;
  junk_reason?: string;
}
