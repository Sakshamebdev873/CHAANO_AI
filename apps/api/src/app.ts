import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import multer from "multer";
import { pinoHttp } from "pino-http";
import { ZodError } from "zod";
import { env } from "./env.js";
import { logger } from "./lib/logger.js";
import { authRouter } from "./routes/auth.js";
import { brochureRouter } from "./routes/brochure.js";
import { escalationsRouter } from "./routes/escalations.js";
import { familyRouter } from "./routes/family.js";
import { filesRouter } from "./routes/files.js";
import { healthRouter } from "./routes/health.js";
import { hooksRouter } from "./routes/hooks.js";
import { leadsRouter } from "./routes/leads.js";
import { statsRouter } from "./routes/stats.js";
import { workspaceRouter } from "./routes/workspace.js";
import { UploadError } from "./services/upload.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN.split(",").map((o) => o.trim()) }));
  // Postgres can't store a NUL character: one in a name or a chat line used to fail the whole save.
  app.use(express.json({ limit: "200kb", reviver: (_key, value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "") : value) }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/health" } }));

  app.use(healthRouter);
  app.use(hooksRouter);
  app.use(leadsRouter);
  app.use(authRouter);
  app.use(filesRouter);
  app.use(escalationsRouter);
  app.use(statsRouter);
  app.use(workspaceRouter);
  app.use(familyRouter);
  app.use(brochureRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "validation", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
      return;
    }
    if (err instanceof UploadError || err instanceof multer.MulterError) {
      res.status(400).json({ error: "upload", message: err.message });
      return;
    }
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "bad_json" });
      return;
    }
    req.log.error({ err }, "unhandled error");
    res.status(500).json({ error: "internal" });
  };
  app.use(onError);

  return app;
}
