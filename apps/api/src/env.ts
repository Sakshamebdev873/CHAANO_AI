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
