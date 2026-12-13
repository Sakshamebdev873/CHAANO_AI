// Usage: pnpm --filter @chhaano/api kipps:check
// Free call (no credits): confirms KIPPS_API_KEY and KIPPS_BASE_URL are right.
import { env } from "../env.js";
import { KippsError, kipps } from "../lib/kipps.js";

try {
  const res = await kipps.credentialTest();
  console.log(`OK ${env.KIPPS_BASE_URL}:`, res);
} catch (err) {
  if (err instanceof KippsError) console.error(`FAILED (${err.status ?? "no status"}): ${err.message}`, err.body ?? "");
  else console.error("FAILED:", err);
  process.exitCode = 1;
}
