// Usage: pnpm --filter @chhaano/api seed
// Creates (or updates) the rep and the backup rep from .env: REP_NAME, REP_PHONE, BACKUP_REP_NAME, BACKUP_REP_PHONE.
// Real numbers live only in .env, never in code. Hot-buyer cards and the escalation monitor need these rows.
import { normalizePhone } from "@chhaano/shared";
import { env } from "../env.js";
import { prisma } from "../lib/prisma.js";

async function upsertRep(name: string | undefined, phone: string | undefined, isBackup: boolean) {
  const label = isBackup ? "backup rep" : "rep";
  if (!phone) {
    console.log(`  skip ${label}: ${isBackup ? "BACKUP_REP_PHONE" : "REP_PHONE"} is not set`);
    return;
  }
  const p = normalizePhone(phone);
  if (!p.ok) {
    console.error(`  ${label}: ${phone} is not a valid mobile number`);
    process.exitCode = 1;
    return;
  }
  const rep = await prisma.rep.upsert({
    where: { phone: p.e164 },
    create: { name: name ?? (isBackup ? "Backup rep" : "Rep"), phone: p.e164, isBackup },
    update: { ...(name ? { name } : {}), isBackup },
  });
  console.log(`  ${label}: ${rep.name} (…${rep.phone.slice(-4)})`);
}

try {
  await upsertRep(env.REP_NAME, env.REP_PHONE, false);
  await upsertRep(env.BACKUP_REP_NAME, env.BACKUP_REP_PHONE, true);
  const count = await prisma.rep.count();
  console.log(`OK: ${count} rep(s) in the database`);
} finally {
  await prisma.$disconnect();
}
