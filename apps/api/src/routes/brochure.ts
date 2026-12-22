import { Router } from "express";
import { env } from "../env.js";

/**
 * A short public link to the project brochure, for the knowledge base. Kipps takes a .pdf URL out of Riya's
 * reply and tries to send it as an image, so the buyer saw "Brochure PDF:" with no link (22 Dec live test).
 */
export const brochureRouter = Router();

brochureRouter.get("/brochure", (_req, res) => {
  res.redirect(302, env.PROJECT_BROCHURE_URL);
});
