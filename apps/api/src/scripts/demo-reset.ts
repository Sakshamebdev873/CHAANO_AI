// Usage: pnpm demo:reset [--phone 98xxxxxxxx] [--yes]
// Clears test leads before a demo run: every real (non-simulated) lead, or only the one --phone, with its
// enquiries, scores, escalations, follow-ups and timeline (all cascade). The simulated 500 stay, so the
// "500 → 15" funnel is untouched. Users and reps are never touched.
// Without --yes it only prints what it would delete.
import { parseArgs } from "node:util";
import { normalizePhone } from "@chhaano/shared";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";

const { values } = parseArgs({ options: { phone: { type: "string" }, yes: { type: "boolean", default: false } } });

let where: Prisma.LeadWhereInput = { isSimulated: false };
if (values.phone) {
  const p = normalizePhone(values.phone);
  if (!p.ok) {
    console.error(`not a valid phone: ${values.phone}`);
    process.exit(1);
  }
  where = { isSimulated: false, phone: p.e164 };
}

try {
  const leads = await prisma.lead.findMany({ where, select: { id: true, phone: true, firstName: true, stage: true } });
  const ids = leads.map((l) => l.id);
  const [escalations, followUps, events] = await Promise.all([
    prisma.escalation.count({ where: { leadId: { in: ids } } }),
    prisma.followUp.count({ where: { leadId: { in: ids } } }),
    prisma.event.count({ where: { leadId: { in: ids } } }),
  ]);
  const simulated = await prisma.lead.count({ where: { isSimulated: true } });

  console.log(`${leads.length} test lead(s), ${escalations} escalation(s), ${followUps} follow-up(s), ${events} timeline event(s)`);
  for (const l of leads.slice(0, 20)) console.log(`  ${l.phone}  ${l.firstName ?? "-"}  ${l.stage}`);
  if (leads.length > 20) console.log(`  … and ${leads.length - 20} more`);
  console.log(`${simulated} simulated leads stay`);

  if (!values.yes) {
    console.log("dry run: add --yes to delete");
  } else if (leads.length > 0) {
    const removed = await prisma.lead.deleteMany({ where: { id: { in: ids } } });
    console.log(`deleted ${removed.count} lead(s)`);
  }
} finally {
  await prisma.$disconnect();
}
