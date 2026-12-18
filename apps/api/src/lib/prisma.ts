import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../env.js";

// DB tests run on PGlite, which shares one session between all connections: one query's expected error (a unique
// violation) then breaks another's ("portal does not exist"). One connection keeps them in line.
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL, ...(process.env.VITEST ? { max: 1 } : {}) });

// Neon over a slow link can take 2-3 s to open a connection; Prisma's default 2 s maxWait then fails the first
// transaction after idle with P2028 ("Unable to start a transaction in the given time").
export const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10_000, timeout: 15_000 } });
