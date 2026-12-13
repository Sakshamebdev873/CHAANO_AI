import { loginSchema, type PublicUser, signupSchema } from "@chhaano/shared";
import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { requireServer } from "../middleware/auth.js";

/**
 * Accounts. Only the Next.js server calls these (X-Server-Secret); it owns the login cookie,
 * the team-code check for signups and the brute-force lockout.
 */
export const authRouter = Router();
authRouter.use("/api/auth", requireServer);

const toPublic = (u: { id: string; name: string; email: string }): PublicUser => ({ id: u.id, name: u.name, email: u.email });

authRouter.post("/api/auth/signup", async (req, res) => {
  const input = signupSchema.parse(req.body);
  try {
    const user = await prisma.user.create({
      data: { name: input.name, email: input.email, passwordHash: await hashPassword(input.password) },
    });
    await prisma.event.create({ data: { type: "user.signup", payload: { userId: user.id } } });
    res.status(201).json({ user: toPublic(user) });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({ error: "email_taken" });
      return;
    }
    throw err;
  }
});

authRouter.post("/api/auth/login", async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  // Always run one scrypt, so response time doesn't reveal which emails have accounts.
  const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    res.status(401).json({ error: "invalid_credentials" });
    return;
  }
  res.json({ user: toPublic(user) });
});
