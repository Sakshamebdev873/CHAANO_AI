// Temporary follow-up flow test on the user's own number (…3746). Not committed.
// Usage: tsx _flow-test.ts hot|warm|noreply|status
import { env } from "../env.js";
import { prisma } from "../lib/prisma.js";
const PHONE = "+918738853746";
const base = `http://localhost:${env.PORT}`;
const mode = process.argv[2] ?? "status";
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  return `${res.status} ${t.slice(0, 300)}`;
}
async function fresh() {
  const del = await prisma.lead.deleteMany({ where: { phone: PHONE } });
  console.log("deleted old test leads:", del.count);
  console.log("intake:", await call("POST", "/api/leads", { firstName: "Saksham", phone: PHONE, project: "Demo Heights", location: "Wakad, Pune", budget: "80 lakh", bhk: "2", source: "form", consent: true, consentSource: "follow-up test" }));
}
const hook = (b: object) => call("POST", "/hooks/kipps/qualification", { phone: PHONE, name: "Saksham", ...b }, { "x-chhaano-secret": env.HOOK_SECRET ?? "" });

if (mode === "opener") {
  await fresh();
} else if (mode === "hot") {
  await fresh();
  console.log("qualification:", await hook({ budget: "85 lakh", bhk: "2 BHK", locality: "Wakad", timeline: "2 mahine", purpose: "self use", loan_status: "loan pre-approved", decision_maker: "khud", visit_slot: "Saturday 11am", answers: 6 }));
} else if (mode === "warm") {
  await fresh();
  console.log("qualification:", await hook({ budget: "80 lakh", bhk: "2 BHK", locality: "Wakad", timeline: "6 mahine", purpose: "self use", visit_slot: "", answers: 4 }));
} else if (mode === "noreply") {
  const lead = await prisma.lead.findFirst({ where: { phone: PHONE } });
  console.log("no-reply:", await call("POST", `/demo/no-reply/${lead!.id}`, {}, { "x-server-secret": env.SERVER_SECRET ?? "" }));
}
await new Promise((r) => setTimeout(r, 3000));
const lead = await prisma.lead.findFirst({ where: { phone: PHONE }, include: { events: { orderBy: { createdAt: "asc" } }, followUps: true, escalations: true } });
if (!lead) { console.log("no lead"); process.exit(0); }
console.log(`\nLEAD tier=${lead.tier} score=${lead.leadScore} stage=${lead.stage} slot="${lead.visitSlotText}" at=${lead.visitSlot?.toISOString()}`);
for (const e of lead.events) console.log(" ", e.createdAt.toISOString().slice(11, 19), e.type, JSON.stringify(e.payload).slice(0, 220));
for (const f of lead.followUps) console.log("  FOLLOWUP", f.kind, f.status, "due", f.dueAt.toISOString().slice(11, 19), f.error ?? "");
for (const x of lead.escalations) console.log("  ESCALATION", x.status);
await prisma.$disconnect();
