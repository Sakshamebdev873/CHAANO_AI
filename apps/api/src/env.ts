import "dotenv/config";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === "" ? undefined : v.trim()));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  /**
   * This API's public address (the ngrok domain), e.g. https://x.ngrok-free.dev. The family page link
   * (/f/<token>) is built on it, so a buyer's family can open it on their own phone. Unset = no family link.
   */
  PUBLIC_API_ORIGIN: optional,
  KIPPS_API_KEY: optional,
  KIPPS_BASE_URL: z.string().url().default("https://backend.kipps.ai"),
  KIPPS_TRIAGE_WEBHOOK_URL: optional,
  KIPPS_WHATSAPP_AGENT_ID: optional,
  KIPPS_VOICEBOT_ID: optional,
  /** File storage. Every stored file goes to Cloudinary. */
  CLOUDINARY_CLOUD_NAME: optional,
  CLOUDINARY_API_KEY: optional,
  CLOUDINARY_API_SECRET: optional,
  CLOUDINARY_FOLDER: z.string().trim().min(1).default("chhaano"),
  /** The Triage campaign's uuid. Set it and the worker reads Lead Qualification results from Kipps (backup to save_qualification). */
  KIPPS_TRIAGE_CAMPAIGN_ID: optional,
  KIPPS_POLL_SECONDS: z.coerce.number().int().min(10).default(60),
  /** Approved WhatsApp template for the hot-buyer card. Until it exists, cards are logged, not sent. */
  KIPPS_REP_CARD_TEMPLATE: optional,
  /**
   * First WhatsApp to a new consenting lead from the form or an upload (`lead_opener`). Unset = no opener
   * (leave it unset if a Kipps workflow sends its own). OPENER_DAILY_CAP bounds the paid marketing sends per 24 h.
   */
  KIPPS_OPENER_TEMPLATE: optional,
  OPENER_DAILY_CAP: z.coerce.number().int().min(0).default(50),
  /** Buyer-side templates (#10, #11, #12). Each one unset = that message is logged on the timeline, not sent. */
  KIPPS_VISIT_CONFIRM_TEMPLATE: optional,
  KIPPS_VISIT_REMINDER_TEMPLATE: optional,
  KIPPS_NURTURE_TEMPLATE: optional,
  KIPPS_PRECALL_TEMPLATE: optional,
  /**
   * Phase 10 templates (submitted 17 Dec). Each one unset = logged on the timeline, not sent.
   * call_offer: "shall we call you?" (no AI call without the buyer asking). visit_day / visit_missed /
   * visit_feedback: the visit-day buttons, no-show nudge and "kaisa laga?". updates_optin: the 7-day opt-in.
   * buyer_arrived: to the rep when the buyer taps "Pahunch gaya".
   */
  KIPPS_CALL_OFFER_TEMPLATE: optional,
  KIPPS_VISIT_DAY_TEMPLATE: optional,
  KIPPS_VISIT_MISSED_TEMPLATE: optional,
  KIPPS_VISIT_FEEDBACK_TEMPLATE: optional,
  KIPPS_OPTIN_TEMPLATE: optional,
  KIPPS_REP_ARRIVED_TEMPLATE: optional,
  /** Hours before the visit that visit_day ("Pahunch gaya" button) goes out. */
  VISIT_DAY_HOURS: z.coerce.number().positive().default(2),
  /** Minutes after the slot with no "Pahunch gaya" before the visit counts as missed. */
  VISIT_NOSHOW_MINUTES: z.coerce.number().positive().default(60),
  /** Hours after the slot that "kaisa laga?" goes out (only after the buyer arrived). */
  VISIT_FEEDBACK_HOURS: z.coerce.number().positive().default(3),
  /** TRAI: promotional follow-up on an enquiry only within this many days of the buyer's last message, unless they opt in. */
  FOLLOWUP_WINDOW_DAYS: z.coerce.number().positive().default(7),
  /** Days after the buyer's last message that updates_optin asks to keep sending. Must be inside the window. */
  OPTIN_ASK_DAYS: z.coerce.number().positive().default(6),
  /** The broker on the CP Shield proof pack. */
  BROKER_NAME: z.string().trim().min(1).default("Chhaano Demo Realty"),
  /** The broker's MahaRERA agent number (sample until the real one is set). */
  BROKER_RERA: z.string().trim().min(1).default("A52100000000"),
  /** Hours before the visit that the reminder goes out. */
  VISIT_REMINDER_HOURS: z.coerce.number().positive().default(24),
  /** Minutes after the opener with no reply from the buyer before the voice call (precall_notice, then the call). */
  NO_REPLY_CALL_MINUTES: z.coerce.number().positive().default(60),
  /** Buyers are called only from CALL_START_HOUR to CALL_END_HOUR IST; a call due outside waits for the morning. */
  CALL_START_HOUR: z.coerce.number().int().min(0).max(23).default(9),
  CALL_END_HOUR: z.coerce.number().int().min(1).max(24).default(21),
  /** The calling number Kipps dials out from (the dashboard's "Get a call from agent" uses this one). */
  KIPPS_CALL_FROM: z.string().trim().min(1).default("+918031274381"),
  /**
   * Demo only: every voice call (and its precall_notice) goes to this number instead of the buyer's, e.g.
   * your own phone. Set it in .env, never in code. Unset = call the buyer.
   */
  DEMO_CALL_TO: optional,
  /** Hours after a lead turns WARM that the nurture message goes out. */
  NURTURE_DELAY_HOURS: z.coerce.number().positive().default(72),
  /** Demo: every follow-up fires this many minutes after it is planned, whatever the visit date. Only "visit ho nahi payi" waits for the real visit time. */
  FOLLOWUP_DEMO_MINUTES: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.coerce.number().positive().optional()),
  /** The project the broker is selling, as the templates quote it. Defaults are the demo placeholders. */
  PROJECT_NAME: z.string().trim().min(1).default("Demo Heights"),
  /** The project's area, as lead_opener quotes it after the name: "Demo Heights, Wakad". */
  PROJECT_LOCALITY: z.string().trim().min(1).default("Wakad"),
  PROJECT_ADDRESS: z.string().trim().min(1).default("Survey No. 12, Wakad, Pune 411057"),
  PROJECT_RERA: z.string().trim().min(1).default("P52100000000"),
  PROJECT_MAP_URL: z.string().trim().min(1).default("https://maps.google.com/?q=Wakad"),
  PROJECT_POSSESSION: z.string().trim().min(1).default("Dec 2028"),
  PROJECT_PAYMENT_PLAN: z.string().trim().min(1).default("10:80:10 plan, booking pe sirf 10%"),
  /** Where GET /brochure sends the buyer: the public PDF in Cloudinary. */
  PROJECT_BROCHURE_URL: z.string().trim().url().default("https://res.cloudinary.com/dappm3dyi/raw/upload/v1797433693/chhaano-public/demo-heights/demo-heights-brochure.pdf"),
  /** Minutes a rep has to tap "Call kar liya" before the backup rep gets the card. Demo: 2. */
  ESCALATION_MINUTES: z.coerce.number().positive().default(15),
  /**
   * The rep's card failed or Meta didn't deliver it: the rep doesn't know, so waiting the full window only
   * keeps the buyer waiting. The backup step (backup rep's card, call to the buyer) runs this many minutes later.
   */
  CARD_FAILED_BACKUP_MINUTES: z.coerce.number().min(0).default(2),
  WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(5).default(30),
  WORKER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== "false" && v !== "0"),
  /** Reps for `pnpm seed`. Real numbers stay in .env, never in code. */
  REP_NAME: optional,
  REP_PHONE: optional,
  BACKUP_REP_NAME: optional,
  BACKUP_REP_PHONE: optional,
  HOOK_SECRET: optional,
  /** Shared with the Next.js server only. Browsers never see it. Without it, lead-data routes refuse every call. */
  SERVER_SECRET: optional,
  /**
   * Local dev only: "1" lets lead-data routes answer without SERVER_SECRET. Ignored in production.
   * Unset by default, so a deploy that forgets SERVER_SECRET fails closed instead of serving lead PII.
   */
  ALLOW_INSECURE_LOCAL: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
  /** Gemini, for the Rep Coach and `pnpm agreement`. Either name works. Unset = the coach uses the saved fields only. */
  LLM_API_KEY: optional,
  GEMINI_API_KEY: optional,
  LLM_MODEL: optional.transform((v) => v ?? "gemini-2.5-flash"),
});

export type Env = z.infer<typeof schema>;

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env: Env = parsed.data;
