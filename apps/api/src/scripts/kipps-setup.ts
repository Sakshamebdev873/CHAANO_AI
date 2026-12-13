// Usage: pnpm --filter @chhaano/api kipps:setup
// Creates the custom fields Chhaano keeps on every Kipps contact (KIPPS_CUSTOM_FIELDS). Safe to run
// again: a field that already exists is left alone. Free (no credits). Prints each field's id, which
// the Contacts filter API needs as `custom_<id>`; the app looks ids up at runtime, so nothing to copy.
import { KIPPS_CUSTOM_FIELDS } from "@chhaano/shared";
import { KippsError, kipps } from "../lib/kipps.js";

try {
  const existing = await kipps.listCustomFields();
  const byName = new Map(existing.map((f) => [f.name, f]));

  for (const def of KIPPS_CUSTOM_FIELDS) {
    const have = byName.get(def.name);
    if (have) {
      const note = have.type !== def.type ? ` (type is ${have.type}, expected ${def.type}: fix it in Kipps)` : "";
      console.log(`  exists   ${def.name.padEnd(14)} ${have.id}${note}`);
      continue;
    }
    const made = await kipps.createCustomField(def);
    console.log(`  created  ${def.name.padEnd(14)} ${made.id}`);
  }
  console.log(`OK: ${KIPPS_CUSTOM_FIELDS.length} custom fields in place`);
} catch (err) {
  if (err instanceof KippsError) console.error(`FAILED (${err.status ?? "no status"}): ${err.message}`, JSON.stringify(err.body ?? ""));
  else console.error("FAILED:", err);
  process.exitCode = 1;
}
