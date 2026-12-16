import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../env.js";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

// Neon over a slow link can take 2-3 s to open a connection; Prisma's default 2 s maxWait then fails the first
// transaction after idle with P2028 ("Unable to start a transaction in the given time").
export const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10_000, timeout: 15_000 } });
