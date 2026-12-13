import { createApp } from "./app.js";
import { env } from "./env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { startWorker } from "./worker.js";

const server = createApp().listen(env.PORT, () => {
  logger.info(`chhaano api listening on :${env.PORT}`);
});
const stopWorker = startWorker();

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  stopWorker();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
