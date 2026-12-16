import express, { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { FAMILY_JS, renderFamilyNotFound, renderFamilyPage } from "../services/familyPage.js";
import { familyAnswer, familyOpened, familyView, verifyFamilyToken } from "../services/familyService.js";

/**
 * The family page, public on purpose: the buyer forwards the link to family, who open it on their own phone
 * through the ngrok domain. The signed token in the URL is the only key. No login, no CORS (same origin).
 */
export const familyRouter = Router();

familyRouter.use("/f", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }));

const html = (res: Response, status: number, body: string) =>
  res.status(status).set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" }).type("html").send(body);

familyRouter.get("/f/assets/family.js", (_req, res) => {
  res.set("Cache-Control", "public, max-age=300").type("application/javascript").send(FAMILY_JS);
});

/** GET logs nothing: WhatsApp's link-preview bot fetches the page too. The page's script posts /opened. */
familyRouter.get("/f/:token", async (req, res) => {
  const leadId = verifyFamilyToken(String(req.params.token));
  const view = leadId ? await familyView(leadId) : null;
  if (!leadId || !view) return void html(res, 404, renderFamilyNotFound());
  html(res, 200, renderFamilyPage(String(req.params.token), view));
});

familyRouter.post("/f/:token/opened", async (req, res) => {
  const leadId = verifyFamilyToken(String(req.params.token));
  if (leadId) await familyOpened(leadId);
  res.status(204).end();
});

/** A slot button (or "Haan, saath aayenge"): a plain form post, then back to the page, which shows the thank-you. */
familyRouter.post("/f/:token/visit", express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
  const token = String(req.params.token);
  const leadId = verifyFamilyToken(token);
  if (!leadId) return void html(res, 404, renderFamilyNotFound());
  const body = (req.body ?? {}) as { slot?: unknown; join?: unknown };
  const result = await familyAnswer(leadId, {
    slot: typeof body.slot === "string" ? body.slot.slice(0, 40) : undefined,
    join: body.join === "1",
  });
  if (!result.ok && result.error === "not_found") return void html(res, 404, renderFamilyNotFound());
  // closed or bad_slot: the page shows what is true now (facts only, or fresh slots).
  res.redirect(303, `/f/${token}`);
});
