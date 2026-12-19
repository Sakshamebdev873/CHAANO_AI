import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: { NODE_ENV: "test", CALL_START_HOUR: "0", CALL_END_HOUR: "24", HOOK_SECRET: "test-secret", SERVER_SECRET: "test-server-secret", PUBLIC_API_ORIGIN: "https://family.test", KIPPS_API_KEY: "", LLM_API_KEY: "", GEMINI_API_KEY: "", KIPPS_TRIAGE_WEBHOOK_URL: "", KIPPS_WHATSAPP_AGENT_ID: "", KIPPS_REP_CARD_TEMPLATE: "", KIPPS_VOICEBOT_ID: "", DEMO_CALL_TO: "", CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "" },
    fileParallelism: false,
  },
});
