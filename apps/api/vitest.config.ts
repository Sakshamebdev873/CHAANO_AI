import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: { NODE_ENV: "test", HOOK_SECRET: "test-secret", SERVER_SECRET: "test-server-secret", KIPPS_API_KEY: "", KIPPS_TRIAGE_WEBHOOK_URL: "", CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "" },
    fileParallelism: false,
  },
});
