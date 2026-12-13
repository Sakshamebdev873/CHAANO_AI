import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: { NODE_ENV: "test", HOOK_SECRET: "test-secret", SERVER_SECRET: "test-server-secret" },
    fileParallelism: false,
  },
});
