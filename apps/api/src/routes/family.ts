import express, { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { FAMILY_JS, type Notice, renderFamilyNotFound, renderFamilyPage } from "../services/familyPage.js";
import { askFamilyQuestion, familyQuestions, QUESTION_MAX } from "../services/familyQuestions.js";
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
  const asked = view.state === "closed" ? [] : await familyQuestions(leadId);
  const notice = (["limit", "empty", "slow"] as Notice[]).find((n) => n === req.query.q);
  html(res, 200, renderFamilyPage(String(req.params.token), view, asked, notice));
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

/** A question from the family (a button or the text box), then back to the page, which shows the answer. */
const askLimit = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  // Back to the page with a line, not a bare "Too many requests".
  handler: (req, res) => {
    const token = String(req.params.token);
    if (verifyFamilyToken(token)) res.redirect(303, `/f/${token}?q=slow#sawaal`);
    else html(res, 404, renderFamilyNotFound());
  },
});
familyRouter.post("/f/:token/ask", askLimit, express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
  const token = String(req.params.token);
  const leadId = verifyFamilyToken(token);
  if (!leadId) return void html(res, 404, renderFamilyNotFound());
  const body = (req.body ?? {}) as { topic?: unknown; question?: unknown };
  const result = await askFamilyQuestion(leadId, {
    topic: typeof body.topic === "string" ? body.topic : undefined,
    question: typeof body.question === "string" ? body.question.slice(0, QUESTION_MAX * 2) : undefined,
  });
  if (!result.ok && result.error === "not_found") return void html(res, 404, renderFamilyNotFound());
  res.redirect(303, `/f/${token}?q=${result.ok ? "1" : result.error}#sawaal`);
});
