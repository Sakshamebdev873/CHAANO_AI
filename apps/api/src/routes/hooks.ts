import { Router } from "express";
import { requireHookSecret } from "../middleware/auth.js";

export const hooksRouter = Router();

hooksRouter.use("/hooks/kipps", requireHookSecret);

/**
 * Latency probe for the P1-10 test: a Kipps API Function calls this and must get
 * an answer within 5 sec. No DB work on purpose.
 */
hooksRouter.post("/hooks/kipps/ping", (req, res) => {
  res.json({ ok: true, receivedAt: new Date().toISOString(), echo: req.body ?? null });
});
