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
  /** Minutes a rep has to tap "Call kar liya" before the backup rep gets the card. Demo: 2. */
  ESCALATION_MINUTES: z.coerce.number().positive().default(15),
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
  /** Shared with the Next.js server only. Browsers never see it. */
  SERVER_SECRET: optional,
  LLM_API_KEY: optional,
});

export type Env = z.infer<typeof schema>;

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env: Env = parsed.data;
