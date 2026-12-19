// Usage: pnpm --filter @chhaano/api exec tsx src/scripts/e2e-phone.ts <phone>
// End-to-end check on one real number against the running API (localhost:PORT) and live Kipps.
// Sends no WhatsApp and places no call: intake -> Kipps Contact -> duplicate -> qualification -> escalation.
import { weekendSlots } from "../services/familyService.js";
import { env } from "../env.js";

const phone = process.argv[2];
if (!phone) throw new Error("pass a phone number");
const base = `http://localhost:${env.PORT}`;
const serverHeaders: Record<string, string> = env.SERVER_SECRET ? { "x-server-secret": env.SERVER_SECRET } : {};

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json: json as any };
}

async function kippsContact(p: string) {
  const url = new URL("/api/v1/contacts/contacts/", env.KIPPS_BASE_URL);
  url.searchParams.set("search", p.replace(/\D/g, "").slice(-10));
  const res = await fetch(url, { headers: { Authorization: `Api-Key ${env.KIPPS_API_KEY}`, Accept: "application/json" } });
  const body = (await res.json()) as { results?: any[] };
  return body.results?.[0];
}

const step = (n: string) => console.log(`\n=== ${n} ===`);

step("1. Intake form (first enquiry)");
const first = await call("POST", "/api/leads", {
  firstName: "Saksham Test",
  phone,
  project: "Chhaano Heights",
  location: "Wakad, Pune",
  budget: "80 lakh",
  bhk: "2",
  source: "form",
  consent: true,
  consentSource: "e2e test",
});
console.log(first.status, JSON.stringify(first.json));

step("2. Same phone again (duplicate -> enquiry_count 2)");
const second = await call("POST", "/api/leads", { firstName: "Saksham Test", phone, source: "99acres", consent: true });
console.log(second.status, JSON.stringify(second.json));
const leadId: string = second.json.leadId ?? first.json.leadId;

step("3. Kipps Contact");
const c = await kippsContact(phone);
console.log(c ? JSON.stringify({ id: c.id, phone: c.phone_number, name: c.first_name ?? c.name, custom_fields: c.custom_fields ?? c.custom_field_values }, null, 1) : "NOT FOUND");

step("4. save_qualification hook (hot buyer)");
const qual = await call(
  "POST",
  "/hooks/kipps/qualification",
  {
    phone,
    name: "Saksham Test",
    budget: "85 lakh",
    bhk: "2 BHK",
    locality: "Wakad",
    timeline: "2 mahine",
    purpose: "self use",
    loan_status: "loan pre-approved",
    decision_maker: "khud",
    visit_slot: weekendSlots()[0],
    answers: 6,
  },
  { "x-chhaano-secret": env.HOOK_SECRET ?? "" },
);
console.log(qual.status, JSON.stringify(qual.json));

await new Promise((r) => setTimeout(r, 4000)); // background writes + Kipps sync

step("5. Lead in DB (score, tier, timeline)");
const lead = await call("GET", `/api/leads/${leadId}`, undefined, serverHeaders);
const l = lead.json.lead ?? lead.json;
console.log(lead.status, JSON.stringify({ phone: l.phone, tier: l.tier, score: l.score, stage: l.stage, enquiryCount: l.enquiryCount }));
for (const e of (l.events ?? lead.json.events ?? []).slice(0, 12)) console.log("  event:", e.type, e.createdAt ?? "");
for (const e of l.escalations ?? lead.json.escalations ?? []) console.log("  escalation:", e.status, "rep:", e.rep?.name, "due:", e.dueAt ?? e.deadlineAt ?? "");

step("6. Kipps Contact after qualification");
const c2 = await kippsContact(phone);
console.log(c2 ? JSON.stringify(c2.custom_fields ?? c2.custom_field_values ?? c2, null, 1) : "NOT FOUND");
