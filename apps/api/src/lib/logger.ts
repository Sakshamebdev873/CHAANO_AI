import { pino } from "pino";
import { env } from "../env.js";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : "info",
  redact: { paths: ["req.headers.authorization", 'req.headers["x-chhaano-secret"]', 'req.headers["x-server-secret"]', "req.body.password"], remove: true },
  ...(env.NODE_ENV === "development" ? { transport: { target: "pino-pretty", options: { colorize: true } } } : {}),
});
