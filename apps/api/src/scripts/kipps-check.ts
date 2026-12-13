// Usage: pnpm --filter @chhaano/api kipps:check
// Free call (no credits): confirms KIPPS_API_KEY and KIPPS_BASE_URL are right, and shows credits left.
import { env } from "../env.js";
import { KippsError, kipps } from "../lib/kipps.js";

try {
  const orgs = await kipps.credentialTest();
  console.log(`OK ${env.KIPPS_BASE_URL}`);
  for (const o of orgs) {
    console.log(`  ${o.name}: ${o.available_credits} credits, plan ${o.plan_name ?? "?"}, WhatsApp allowed: ${o.whatsapp_integration_allowed ?? "?"}`);
  }
} catch (err) {
  if (err instanceof KippsError) console.error(`FAILED (${err.status ?? "no status"}): ${err.message}`, err.body ?? "");
  else console.error("FAILED:", err);
  process.exitCode = 1;
}
