import type { BuyerTap } from "@chhaano/shared";
import type { Lead } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";

/** What each buyer tap does. Every tap is already on the timeline as `buyer.tap` before this runs. */
export async function handleTap(lead: Lead, tap: BuyerTap, at: Date): Promise<void> {
  switch (tap) {
    default:
      await prisma.event.create({ data: { leadId: lead.id, type: "tap.logged", payload: { tap, at: at.toISOString() } } });
  }
}
