import type { BuyerTap } from "@chhaano/shared";
import type { Lead } from "../generated/prisma/client.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";
import { callOnRequest } from "./followUpService.js";

/** What each buyer tap does. Every tap is already on the timeline as `buyer.tap` before this runs. */
export async function handleTap(lead: Lead, tap: BuyerTap, at: Date): Promise<void> {
  switch (tap) {
    case "call_me": {
      // The buyer asked: the AI calls now (or at 9 am if it is night). Consent is logged first.
      const outcome = await callOnRequest(lead, "buyer_tap", new Date(Math.max(at.getTime(), Date.now())));
      logger.info({ leadId: lead.id, outcome }, "buyer asked for a call");
      return;
    }
    case "no_call":
      await prisma.event.create({ data: { leadId: lead.id, type: "call.declined", payload: { at: at.toISOString() } } });
      return;
    default:
      await prisma.event.create({ data: { leadId: lead.id, type: "tap.logged", payload: { tap, at: at.toISOString() } } });
  }
}
