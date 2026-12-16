// Which Kipps contact tags a lead gets from our side, so the Contacts screen is right even when the
// WhatsApp agent skips its Tag Contact functions. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";
import type { Lead } from "../generated/prisma/client.js";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let mod: typeof import("./leadService.js");
beforeAll(async () => {
  mod = await import("./leadService.js");
});

const lead = (over: Partial<Lead>) => ({ tier: null, stage: "QUALIFYING", visitSlotText: null, visitSlot: null, ...over }) as unknown as Lead;

describe("contactTags", () => {
  it("a new lead only carries our own tag", () => {
    expect(mod.contactTags(lead({}))).toEqual(["chhaano"]);
  });

  it("HOT → hot-lead, a visit slot → visit-booked", () => {
    expect(mod.contactTags(lead({ tier: "HOT", stage: "VISIT_BOOKED", visitSlotText: "Sat 19 Dec, 4pm" }))).toEqual(["chhaano", "hot-lead", "visit-booked"]);
    expect(mod.contactTags(lead({ tier: "WARM", stage: "WARM" }))).toEqual(["chhaano"]);
  });

  it("extra tags (human-handoff) are added once", () => {
    expect(mod.contactTags(lead({ tier: "HOT" }), ["human-handoff", "hot-lead"])).toEqual(["chhaano", "hot-lead", "human-handoff"]);
  });

  it("toKippsContact sends those tags", () => {
    const l = lead({ tier: "HOT", phone: "+919812345678", sources: ["form"], enquiryCount: 1, leadScore: 80 } as Partial<Lead>);
    expect(mod.toKippsContact(l).tags).toEqual(["chhaano", "hot-lead"]);
  });
});
