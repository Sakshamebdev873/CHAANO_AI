// Kipps client against a mocked fetch: no network, no credits.
import type { KippsContactBody } from "@chhaano/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.KIPPS_API_KEY = "test-key";
process.env.KIPPS_BASE_URL = "https://backend.kipps.ai";
process.env.KIPPS_WHATSAPP_AGENT_ID = "agent-1";
process.env.KIPPS_VOICEBOT_ID = "voicebot-1";
process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let mod: typeof import("./kipps.js");
beforeAll(async () => {
  mod = await import("./kipps.js");
});

type Call = { method: string; url: string; body: unknown };
const calls: Call[] = [];

/** Queue of responses, served in order. */
function mockFetch(...responses: Array<{ status?: number; json: unknown }>) {
  const queue = [...responses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const next = queue.shift();
      if (!next) throw new Error(`unexpected fetch ${init.method} ${url}`);
      return new Response(JSON.stringify(next.json), { status: next.status ?? 200 });
    }),
  );
}

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

const body: KippsContactBody = {
  phone_number: "+919812345678",
  first_name: "Rahul",
  source: "MANUAL",
  tags: ["chhaano"],
  custom_fields: { enquiry_count: 2, stage: "new", budget: 8_000_000 },
};

describe("samePhone", () => {
  it("matches with or without country code", () => {
    expect(mod.samePhone("+919812345678", "919812345678")).toBe(true);
    expect(mod.samePhone("+919812345678", "9812345678")).toBe(true);
    expect(mod.samePhone("+919812345678", "+919812345679")).toBe(false);
  });
});

describe("credentialTest", () => {
  it("calls /tenant/organizations/ with the Api-Key header", async () => {
    mockFetch({ json: [{ id: "o1", name: "Org", available_credits: "1000" }] });
    const orgs = await mod.kipps.credentialTest();
    expect(orgs[0]?.available_credits).toBe("1000");
    expect(calls[0]?.url).toBe("https://backend.kipps.ai/tenant/organizations/");
    const init = vi.mocked(fetch).mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe("Api-Key test-key");
  });
});

describe("upsertContact", () => {
  it("POSTs a new contact when search finds no exact phone match", async () => {
    mockFetch({ json: { results: [{ id: "c9", phone_number: "+919812345670" }] } }, { status: 201, json: {} });
    await expect(mod.kipps.upsertContact(body)).resolves.toEqual({ action: "created" });
    expect(calls[0]?.url).toContain("/api/v1/contacts/contacts/?search=9812345678");
    expect(calls[1]).toMatchObject({ method: "POST", url: "https://backend.kipps.ai/api/v1/contacts/contacts/", body });
  });

  it("PATCHes the match without touching phone or source", async () => {
    mockFetch({ json: { results: [{ id: "c1", phone_number: "919812345678" }] } }, { json: {} });
    await expect(mod.kipps.upsertContact(body)).resolves.toEqual({ action: "updated", contactId: "c1" });
    expect(calls[1]?.method).toBe("PATCH");
    expect(calls[1]?.url).toBe("https://backend.kipps.ai/api/v1/contacts/contacts/c1/");
    expect(calls[1]?.body).toEqual({ first_name: "Rahul", tags: ["chhaano"], custom_fields: body.custom_fields });
  });

  it("keeps tags Kipps already has (e.g. Riya's hot-lead) when it PATCHes", async () => {
    mockFetch(
      { json: { results: [{ id: "c1", phone_number: "919812345678", tags: [{ id: "t1", name: "hot-lead" }, { id: "t2", name: "chhaano" }, "visit-booked"] }] } },
      { json: {} },
    );
    await mod.kipps.upsertContact(body);
    expect((calls[1]?.body as { tags: string[] }).tags).toEqual(["chhaano", "hot-lead", "visit-booked"]);
  });

  it("takes off the tags it is told to drop, and keeps the rest", async () => {
    mockFetch({ json: { results: [{ id: "c1", phone_number: "919812345678", tags: [{ id: "t1", name: "hot-lead" }, "human-handoff", "visit-booked"] }] } }, { json: {} });
    await mod.kipps.upsertContact(body, ["hot-lead", "visit-booked"]);
    expect((calls[1]?.body as { tags: string[] }).tags).toEqual(["chhaano", "human-handoff"]);
  });

  it("falls back to PATCH when the POST loses a create race (400)", async () => {
    mockFetch(
      { json: { results: [] } },
      { status: 400, json: { phone_number: ["already exists"] } },
      { json: { results: [{ id: "c2", phone_number: "+919812345678" }] } },
      { json: {} },
    );
    await expect(mod.kipps.upsertContact(body)).resolves.toEqual({ action: "updated", contactId: "c2" });
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST", "GET", "PATCH"]);
  });

  it("throws a KippsError on a 401", async () => {
    mockFetch({ status: 401, json: { detail: "bad key" } });
    await expect(mod.kipps.upsertContact(body)).rejects.toMatchObject({ name: "KippsError", status: 401 });
  });
});

describe("bulk upsert", () => {
  it("writes a CSV with a column per custom field, quoting where needed", () => {
    const [csv] = mod.toContactsCsvChunks([body, { phone_number: "+919800000001", first_name: 'A "B", C', custom_fields: { bhk: "3" } }]);
    expect(csv?.split("\n")).toEqual([
      "phone_number,first_name,tags,enquiry_count,stage,budget,bhk",
      "+919812345678,Rahul,chhaano,2,new,8000000,",
      '+919800000001,"A ""B"", C",,,,,3',
    ]);
  });

  it("splits into chunks under the size cap, each with the header", () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ ...body, phone_number: `+9198000000${String(i).padStart(2, "0")}` }));
    const chunks = mod.toContactsCsvChunks(rows, 400);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(400);
      expect(c.startsWith("phone_number,")).toBe(true);
    }
    expect(chunks.reduce((n, c) => n + c.split("\n").length - 1, 0)).toBe(50);
  });

  it("sums results across chunks", async () => {
    mockFetch({ json: { total_rows: 1, created: 1, updated: 0, failed: 0, errors: [] } });
    const r = await mod.kipps.bulkUpsertContacts([body]);
    expect(r).toEqual({ total_rows: 1, created: 1, updated: 0, failed: 0, errors: [] });
    expect(calls[0]?.url).toBe("https://backend.kipps.ai/api/v1/contacts/contacts/bulk_upload_text/");
    expect(calls[0]?.body).toHaveProperty("csv_text");
  });
});

describe("STOP on WhatsApp", () => {
  it.each([
    ["Button: STOP", true],
    ["STOP", true],
    ["stop", true],
    ["Message mat bhejo", true],
    ["मत भेजो", true],
    ["Unsubscribe please", true],
    ["Button: Baad mein", false],
    ["bus stop ke paas hai?", false],
    ["stop by on Saturday", false],
    ["2 BHK ka price kya hai?", false],
  ])("isStopMessage(%j) = %s", (text, want) => {
    expect(mod.isStopMessage(text)).toBe(want);
  });

  it("buyerStopAt: the latest STOP the buyer sent, from this phone's conversation only", async () => {
    mockFetch({
      json: {
        results: [
          { phone_number: "919812345678", messages: [
            { role: "assistant", content: "STOP bhejein, hum dobara message nahi karenge", created_at: "2026-12-15T15:36:16" },
            { role: "user", content: "Button: STOP", created_at: "2026-12-15T15:37:37.1" },
            { role: "user", content: "2 BHK ka price?", created_at: "2026-12-15T17:19:40" },
          ] },
          { phone_number: "919812345670", messages: [{ role: "user", content: "STOP", created_at: "2026-12-15T18:00:00" }] },
        ],
      },
    });
    const at = await mod.kipps.buyerStopAt("+919812345678");
    expect(at?.toISOString()).toBe("2026-12-15T15:37:37.100Z");
  });

  it.each([
    ["START", true],
    ["start", true],
    ["Unstop", true],
    ["Start karo phir se", true],
    ["Button: STOP", false],
    ["Kab start hoga construction?", false],
    ["Start date kya hai construction ki?", false],
    ["start kab hoga?", false],
    ["Dobara start karo", true],
  ])("isStartMessage(%j) = %s", (text, want) => {
    expect(mod.isStartMessage(text)).toBe(want);
    if (want) expect(mod.isStopMessage(text)).toBe(false);
  });

  it("buyerStopAt: a START after the latest STOP lifts it; a STOP after START counts again", async () => {
    const chat = (msgs: Array<[string, string]>) => ({
      json: { results: [{ phone_number: "919812345678", messages: msgs.map(([content, created_at]) => ({ role: "user", content, created_at })) }] },
    });
    mockFetch(chat([["STOP", "2026-12-16T16:26:15"], ["START", "2026-12-16T16:40:00"]]));
    expect(await mod.kipps.buyerStopAt("+919812345678")).toBeNull();
    mockFetch(chat([["START", "2026-12-16T16:20:00"], ["Button: STOP", "2026-12-16T16:26:15"]]));
    expect((await mod.kipps.buyerStopAt("+919812345678"))?.toISOString()).toBe("2026-12-16T16:26:15.000Z");
  });

  it("buyerRestartAt: only when START is the buyer's newest message", async () => {
    const chat = (msgs: Array<[string, string]>) => ({
      json: { results: [{ phone_number: "919812345678", messages: msgs.map(([content, created_at]) => ({ role: "user", content, created_at })) }] },
    });
    mockFetch(chat([["START", "2026-12-20T13:40:40"], ["STOP", "2026-12-20T13:37:00"]]));
    expect((await mod.kipps.buyerRestartAt("+919812345678"))?.toISOString()).toBe("2026-12-20T13:40:40.000Z");
    mockFetch(chat([["START", "2026-12-20T13:40:40"], ["msg mat karo", "2026-12-20T13:44:00"]]));
    expect(await mod.kipps.buyerRestartAt("+919812345678")).toBeNull();
  });

  it("buyerRestartAt: with the time of the STOP, a START followed by another message counts too", async () => {
    const chat = (msgs: Array<[string, string]>) => ({
      json: { results: [{ phone_number: "919812345678", messages: msgs.map(([content, created_at]) => ({ role: "user", content, created_at })) }] },
    });
    const stop = new Date("2026-12-20T14:20:10Z");
    mockFetch(chat([["STOP", "2026-12-20T14:20:10"], ["START", "2026-12-20T14:21:00"], ["Visit Saturday 4pm kar do", "2026-12-20T14:21:30"]]));
    expect((await mod.kipps.buyerRestartAt("+919812345678", stop))?.toISOString()).toBe("2026-12-20T14:21:00.000Z");
    mockFetch(chat([["START", "2026-12-20T14:00:00"], ["Visit Saturday 4pm kar do", "2026-12-20T14:21:30"]]));
    expect(await mod.kipps.buyerRestartAt("+919812345678", stop)).toBeNull();
    mockFetch(chat([["START", "2026-12-20T14:21:00"], ["msg mat karo", "2026-12-20T14:21:30"]]));
    expect(await mod.kipps.buyerRestartAt("+919812345678", stop)).toBeNull();
  });

  it("buyerStopAt: null when the buyer never said STOP", async () => {
    mockFetch({ json: { results: [{ phone_number: "919812345678", messages: [{ role: "user", content: "Haan, details bhejo", created_at: "2026-12-15T15:37:37" }] }] } });
    expect(await mod.kipps.buyerStopAt("+919812345678")).toBeNull();
  });
});

describe("Riya's handoff line", () => {
  it("isHandoffLine: the prompt's fixed sentence and close variants, not other replies", () => {
    expect(mod.isHandoffLine("Main hamare property expert ko jod rahi hoon, woh isi chat mein jaldi reply karenge.")).toBe(true);
    expect(mod.isHandoffLine("Main aapko hamari sales team se jod rahi hun.")).toBe(true);
    expect(mod.isHandoffLine("Hamare property expert 15 minute ke andar aapko call karenge.")).toBe(false);
    expect(mod.isHandoffLine("Slot note kar liya. Calendar invite bhejne ke liye email share kar dijiye.")).toBe(false);
    expect(mod.isHandoffLine(null)).toBe(false);
  });

  it("isHandoffLine: the model's rewordings count; the holding line after a handoff doesn't", () => {
    expect(mod.isHandoffLine("Main aapko hamare property expert se connect kar rahi hoon.")).toBe(true);
    expect(mod.isHandoffLine("Aapki baat hamare sales manager se karwa rahi hoon.")).toBe(true);
    expect(mod.isHandoffLine("Main hamare expert se aapki baat karwa rahi hoon.")).toBe(true);
    expect(mod.isHandoffLine("Main aapko team se transfer kar rahi hoon.")).toBe(true);
    expect(mod.isHandoffLine("Connecting you to our property expert now.")).toBe(true);
    expect(mod.isHandoffLine("Hamare expert jaldi isi chat mein reply karenge.")).toBe(false);
  });

  it("the open-question line is not a handoff, and the questions that lead to it don't ask for a person", () => {
    for (const line of [
      "Yeh main hamare expert se confirm karwa ke bataati hoon.",
      "Yeh main hamare expert se confirm karwa ke bataati hoon. Aapko 2 BHK chahiye ya 3 BHK?",
      "Main confirm karke bataati hoon",
      "यह मैं हमारे expert से confirm करवा के बताती हूँ।",
    ]) {
      expect(mod.isHandoffLine(line), line).toBe(false);
    }
    for (const ask of ["Photos bhejo", "brochure aur floor plan bhej do", "kaunsa floor khali hai?", "80L pe EMI kitni banegi?", "builder ke pehle projects kaunse hain?"]) {
      expect(mod.asksForPerson(ask), ask).toBe(false);
    }
  });

  it("asksForPerson: the buyer wants a human, in Hinglish, English or Hindi; not a refusal or a question about the bot", () => {
    for (const ask of [
      "Mujhe kisi insaan se baat karni hai",
      "insaan se baat karao",
      "Button: Talk to a real person",
      "kisi human se connect karo please",
      "manager se baat karni hai",
      "मुझे किसी इंसान से बात करनी है",
    ]) {
      expect(mod.asksForPerson(ask), ask).toBe(true);
    }
    for (const other of ["insaan se baat nahi karni, aap hi batao", "Aap insaan ho ya bot?", "call karo", "2 BHK ka price kya hai?", null]) {
      expect(mod.asksForPerson(other), String(other)).toBe(false);
    }
  });

  it("recentChats: every chat on the agent, all pages up to the limit, messages oldest first", async () => {
    mockFetch(
      {
        json: {
          next: "https://backend.kipps.ai/integrations/whatsapp-conversation-by-number/?agent=agent-1&page=2",
          results: [
            { phone_number: "919812345601", manual_reply_enabled: false, messages: [
              { role: "assistant", content: "b", created_at: "2026-12-15T18:52:01.7" },
              { role: "user", content: "a", created_at: "2026-12-15T18:51:58" },
              { role: "user", content: "no time" },
            ] },
          ],
        },
      },
      { json: { next: null, results: [{ phone_number: "+919812345602", manual_reply_enabled: true, messages: [] }] } },
    );
    const chats = await mod.kipps.recentChats();
    expect(calls[0]?.url).toContain("agent=agent-1");
    expect(calls[1]?.url).toContain("page=2");
    expect(chats).toHaveLength(2);
    expect(chats[0]?.messages.map((m) => m.content)).toEqual(["a", "b"]);
    expect(chats[0]?.messages[1]?.at.toISOString()).toBe("2026-12-15T18:52:01.700Z");
    expect(chats[1]).toMatchObject({ phone: "+919812345602", manual: true });
  });

  it("recentChats: stops at maxPages", async () => {
    mockFetch({ json: { next: "https://backend.kipps.ai/x?page=2", results: [] } });
    expect(await mod.kipps.recentChats(1)).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe("phoneCall", () => {
  it("dials out the way the dashboard's \"Get a call from agent\" does, from Kipps' calling number", async () => {
    mockFetch({ json: { message: "Outbound SIP call initiated!", room_name: "phone-call-outbound_x" } });
    await expect(mod.kipps.phoneCall("+919812345678", "Rahul")).resolves.toMatchObject({ room_name: "phone-call-outbound_x" });
    expect(calls).toEqual([
      {
        method: "POST",
        url: "https://backend.kipps.ai/speech/outbound-sip-call/",
        body: { voicebot_id: "voicebot-1", end_user_number: "+919812345678", did_number: "+918031274381", participant_name: "Rahul" },
      },
    ]);
  });
});
