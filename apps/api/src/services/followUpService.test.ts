// Pure parts of the follow-up service: slot parsing, template parameters, due times. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";

// Pinned here so a local .env (dotenv never overrides) cannot change the expectations.
Object.assign(process.env, {
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused@localhost/unused",
  FOLLOWUP_DEMO_MINUTES: "",
  VISIT_REMINDER_HOURS: "24",
  NURTURE_DELAY_HOURS: "72",
  NO_REPLY_CALL_MINUTES: "60",
  VISIT_DAY_HOURS: "2",
  VISIT_NOSHOW_MINUTES: "60",
  VISIT_FEEDBACK_HOURS: "3",
  FOLLOWUP_WINDOW_DAYS: "7",
  OPTIN_ASK_DAYS: "6",
  PROJECT_NAME: "Demo Heights",
  PROJECT_ADDRESS: "Survey No. 12, Wakad, Pune 411057",
  PROJECT_RERA: "P52100000000",
  PROJECT_MAP_URL: "https://maps.google.com/?q=Wakad",
  PROJECT_POSSESSION: "Dec 2028",
  PROJECT_PAYMENT_PLAN: "10:80:10 plan",
});

let mod: typeof import("./followUpService.js");
beforeAll(async () => {
  mod = await import("./followUpService.js");
});

const NOW = new Date("2026-12-14T06:30:00Z"); // 14 Dec, 12:00 IST
const ist = (iso: string) => new Date(`${iso}+05:30`);

describe("parseVisitSlot", () => {
  it.each([
    ["Sat 21 Dec, 11am", "2026-12-21T11:00:00"],
    ["21 December 4:30 PM", "2026-12-21T16:30:00"],
    ["Sun 22nd Dec 12pm", "2026-12-22T12:00:00"],
    ["22 Dec, 12am", "2026-12-22T00:00:00"],
    ["21 Dec 17:15", "2026-12-21T17:15:00"],
    ["21 Dec", "2026-12-21T11:00:00"],
    ["5 Jan, 10am", "2027-01-05T10:00:00"],
    ["14 Dec 2026, 6pm", "2026-12-14T18:00:00"],
    // Weekdays: NOW is Monday 14 Dec, 12:00 IST.
    ["Saturday 4pm", "2026-12-19T16:00:00"],
    ["Sun 11:30 am", "2026-12-20T11:30:00"],
    ["Mon 6pm", "2026-12-14T18:00:00"],
    ["Monday 11am", "2026-12-21T11:00:00"],
    ["Sunday shaam 4 baje", "2026-12-20T16:00:00"],
    ["Sat 17:00", "2026-12-19T17:00:00"],
  ])("%s → %s IST", (text, iso) => {
    expect(mod.parseVisitSlot(text, NOW)?.toISOString()).toBe(ist(iso).toISOString());
  });

  it("reads ISO with its own offset", () => {
    expect(mod.parseVisitSlot("2026-12-21T11:00:00+05:30", NOW)?.toISOString()).toBe("2026-12-21T05:30:00.000Z");
    expect(mod.parseVisitSlot("2026-12-21T05:30:00Z", NOW)?.toISOString()).toBe("2026-12-21T05:30:00.000Z");
  });

  it.each([
    ["2026-12-20 16:00", "2026-12-20T16:00:00"],
    ["2026-12-20T16:00", "2026-12-20T16:00:00"],
    ["2026-12-20T16:00:00", "2026-12-20T16:00:00"],
    ["2026-12-20 4pm", "2026-12-20T16:00:00"],
    ["2026-12-20 shaam 4 baje", "2026-12-20T16:00:00"],
    ["2026-12-20", "2026-12-20T11:00:00"],
  ])("ISO without an offset is IST, whatever the server zone: %j", (text, iso) => {
    expect(mod.parseVisitSlot(text, NOW)?.toISOString()).toBe(ist(iso).toISOString());
  });

  it("ISO with a time that makes no sense → null", () => {
    expect(mod.parseVisitSlot("2026-12-20 sometime", NOW)).toBeNull();
  });

  it.each(["kal shaam", "weekend", "", null, "31 Foo 11am", "21 Dec 25:00", "Saturday", "Sat 25:00"])("vague or bad %j → null", (text) => {
    expect(mod.parseVisitSlot(text as string | null, NOW)).toBeNull();
  });
});

describe("templateParams", () => {
  const lead = { firstName: "Rahul", visitSlot: ist("2026-12-21T11:00:00"), visitSlotText: "Sat 21 Dec, 11am", bhk: "3bhk" };

  it("visit_confirmation: project, slot as said, address, RERA", () => {
    expect(mod.templateParams("visit_confirmation", lead)).toEqual(["Demo Heights", "Sat 21 Dec, 11am", "Survey No. 12, Wakad, Pune 411057", "P52100000000"]);
  });

  it("visit_reminder: IST time, project, address, map", () => {
    expect(mod.templateParams("visit_reminder", lead)).toEqual(["11:00 AM", "Demo Heights", "Survey No. 12, Wakad, Pune 411057", "https://maps.google.com/?q=Wakad"]);
  });

  it("visit_reminder without a parsed time falls back to the text", () => {
    expect(mod.templateParams("visit_reminder", { ...lead, visitSlot: null })[0]).toBe("Sat 21 Dec, 11am");
  });

  it("warm_nurture: name, BHK, plan, possession, RERA", () => {
    expect(mod.templateParams("warm_nurture", lead)).toEqual(["Rahul", "3 BHK", "10:80:10 plan", "Dec 2028", "P52100000000"]);
    expect(mod.templateParams("warm_nurture", { ...lead, bhk: "2" })[1]).toBe("2 BHK");
    expect(mod.templateParams("warm_nurture", { ...lead, bhk: null, firstName: null })).toEqual(["ji", "Demo Heights", "10:80:10 plan", "Dec 2028", "P52100000000"]);
  });

  it("lead_opener: name, and always our project with its locality", () => {
    expect(mod.templateParams("lead_opener", lead)).toEqual(["Rahul", "Demo Heights, Wakad"]);
    // The agent only knows Demo Heights, so another project or the buyer's own area never reaches the opener.
    expect(mod.templateParams("lead_opener", { ...lead, project: "Skyline Towers", location: "Baner" })).toEqual(["Rahul", "Demo Heights, Wakad"]);
    expect(mod.templateParams("lead_opener", { ...lead, firstName: " ", project: null, location: null })).toEqual(["ji", "Demo Heights, Wakad"]);
  });

  it("precall_notice: name, project", () => {
    expect(mod.templateParams("precall_notice", lead)).toEqual(["Rahul", "Demo Heights"]);
  });

  it("visit_day: name, time, project, address; visit_missed / visit_feedback: name, project", () => {
    const at = { ...lead, visitSlot: ist("2026-12-21T11:00:00") };
    expect(mod.templateParams("visit_day", at)).toEqual(["Rahul", "11:00 AM", "Demo Heights", "Survey No. 12, Wakad, Pune 411057"]);
    expect(mod.templateParams("visit_missed", at)).toEqual(["Rahul", "Demo Heights"]);
    expect(mod.templateParams("visit_feedback", at)).toEqual(["Rahul", "Demo Heights"]);
  });

  it("call_offer: name, project", () => {
    expect(mod.templateParams("call_offer", { ...lead, firstName: "Asha" })).toEqual(["Asha", "Demo Heights"]);
  });
});

describe("followUpDue", () => {
  it("reminder 24 h before the visit", () => {
    expect(mod.followUpDue("visit_reminder", { visitSlot: ist("2026-12-21T11:00:00") }, NOW)?.toISOString()).toBe(ist("2026-12-20T11:00:00").toISOString());
  });

  it("visit tomorrow but under 24 h away: reminder now", () => {
    expect(mod.followUpDue("visit_reminder", { visitSlot: ist("2026-12-15T10:00:00") }, NOW)?.getTime()).toBe(NOW.getTime());
  });

  it("visit later today: no reminder (the approved text says \"kal\", and the confirmation just went)", () => {
    expect(mod.followUpDue("visit_reminder", { visitSlot: ist("2026-12-14T18:00:00") }, NOW)).toBeNull();
  });

  it("no parsed visit time, or a past one: no reminder", () => {
    expect(mod.followUpDue("visit_reminder", { visitSlot: null }, NOW)).toBeNull();
    expect(mod.followUpDue("visit_reminder", { visitSlot: ist("2026-12-13T11:00:00") }, NOW)).toBeNull();
  });

  it("no-reply call NO_REPLY_CALL_MINUTES after the opener (default 60)", () => {
    expect(mod.followUpDue("no_reply_call", { visitSlot: null }, NOW)?.getTime()).toBe(NOW.getTime() + 60 * 60_000);
  });

  it("call offer NO_REPLY_CALL_MINUTES after the opener", () => {
    expect(mod.followUpDue("call_offer", { visitSlot: null }, NOW)?.getTime()).toBe(NOW.getTime() + 60 * 60_000);
  });

  it("visit day 2 h before, no-show check 1 h after, feedback 3 h after the slot", () => {
    const slot = { visitSlot: ist("2026-12-21T11:00:00") };
    expect(mod.followUpDue("visit_day", slot, NOW)?.toISOString()).toBe(ist("2026-12-21T09:00:00").toISOString());
    expect(mod.followUpDue("visit_check", slot, NOW)?.toISOString()).toBe(ist("2026-12-21T12:00:00").toISOString());
    expect(mod.followUpDue("visit_feedback", slot, NOW)?.toISOString()).toBe(ist("2026-12-21T14:00:00").toISOString());
  });

  it("visit in an hour: visit_day now", () => {
    expect(mod.followUpDue("visit_day", { visitSlot: new Date(NOW.getTime() + 3_600_000) }, NOW)?.getTime()).toBe(NOW.getTime());
  });

  it("a slot we could not read (\"Saturday shaam\"): no visit-day rows", () => {
    for (const k of ["visit_day", "visit_check", "visit_feedback"] as const) expect(mod.followUpDue(k, { visitSlot: null }, NOW)).toBeNull();
  });

  it("nurture 72 h after turning warm", () => {
    expect(mod.followUpDue("warm_nurture", { visitSlot: null }, NOW)?.getTime()).toBe(NOW.getTime() + 72 * 3_600_000);
  });
});

describe("agentDateHints", () => {
  it("today in IST, and the visit as YYYY-MM-DD + HH:MM for the calendar functions", () => {
    expect(mod.agentDateHints("Saturday 4pm", NOW)).toEqual({ today: "2026-12-14 (Monday)", visit_date: "2026-12-19", visit_time: "16:00" });
    expect(mod.agentDateHints("Sat 19 Dec, 12:30 pm", NOW)).toEqual({ today: "2026-12-14 (Monday)", visit_date: "2026-12-19", visit_time: "12:30" });
  });

  it("no slot, or one we cannot read: only today", () => {
    expect(mod.agentDateHints(undefined, NOW)).toEqual({ today: "2026-12-14 (Monday)" });
    expect(mod.agentDateHints("jab free ho", NOW)).toEqual({ today: "2026-12-14 (Monday)" });
  });

  it("just before midnight UTC is already the next day in IST", () => {
    expect(mod.agentDateHints(undefined, new Date("2026-12-15T19:00:00Z")).today).toBe("2026-12-16 (Wednesday)");
  });
});

describe("promoAllowed (7-day window)", () => {
  const created = new Date("2026-12-01T06:30:00Z");
  const day = (n: number) => new Date(created.getTime() + n * 86_400_000);
  const lead = { createdAt: created, lastInboundAt: null, followUpOptIn: null };
  it("inside 7 days of the buyer's last word: yes; after: no", () => {
    expect(mod.promoAllowed(lead, day(6))).toBe(true);
    expect(mod.promoAllowed(lead, day(8))).toBe(false);
  });
  it("counts from their latest message", () => {
    expect(mod.promoAllowed({ ...lead, lastInboundAt: day(5) }, day(11))).toBe(true);
  });
  it("opted in: any time; opted out: never", () => {
    expect(mod.promoAllowed({ ...lead, followUpOptIn: true }, day(30))).toBe(true);
    expect(mod.promoAllowed({ ...lead, followUpOptIn: false }, day(1))).toBe(false);
  });
  it("updates_optin is asked 6 days after the last word", () => {
    expect(mod.followUpDue("updates_optin", { visitSlot: null, createdAt: created, lastInboundAt: null }, day(1))?.getTime()).toBe(day(6).getTime());
  });
});

describe("parseVisitSlot, the way buyers say it (NOW is Monday 14 Dec, 12:00 IST)", () => {
  it.each([
    ["Saturday 4 baje", "2026-12-19T16:00:00"], // was 4 am
    ["Saturday 5:30", "2026-12-19T17:30:00"],
    ["Sat subah 11 baje", "2026-12-19T11:00:00"],
    ["21 Dec shaam 4 baje", "2026-12-21T16:00:00"], // was 11 am
    ["21 Dec 4 baje", "2026-12-21T16:00:00"],
    ["kal 4 baje", "2026-12-15T16:00:00"],
    ["aaj shaam 5 baje", "2026-12-14T17:00:00"],
    ["tomorrow 11am", "2026-12-15T11:00:00"],
    ["parso 12:30pm", "2026-12-16T12:30:00"],
    ["शनिवार शाम चार बजे", "2026-12-19T16:00:00"],
    ["Sunday 12:30pm", "2026-12-20T12:30:00"],
  ])("%s → %s IST", (text, iso) => expect(mod.parseVisitSlot(text, NOW)?.toISOString()).toBe(ist(iso).toISOString()));

  it("a word that only starts like a weekday is not one; a time today that has passed is not a slot", () => {
    expect(mod.parseVisitSlot("month end 4pm", NOW)).toBeNull();
    expect(mod.parseVisitSlot("aaj 10am", NOW)).toBeNull();
  });
});
