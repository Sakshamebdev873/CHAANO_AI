import { loginSchema, passwordChangeSchema, profileSchema, type PublicUser, signupSchema, type UserProfile } from "@chhaano/shared";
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

const toProfile = (u: { id: string; name: string; email: string; createdAt: Date; updatedAt: Date }): UserProfile => ({
  ...toPublic(u),
  createdAt: u.createdAt.toISOString(),
  updatedAt: u.updatedAt.toISOString(),
});

/** Profile page. The Next.js server passes the signed-in user's own id, from the login cookie. */
authRouter.get("/api/auth/users/:id", async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
  if (!user) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ user: toProfile(user) });
});

authRouter.patch("/api/auth/users/:id", async (req, res) => {
  const input = profileSchema.parse(req.body);
  try {
    const user = await prisma.user.update({ where: { id: String(req.params.id) }, data: { name: input.name } });
    res.json({ user: toProfile(user) });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    throw err;
  }
});

authRouter.post("/api/auth/users/:id/password", async (req, res) => {
  const input = passwordChangeSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
  const ok = await verifyPassword(input.currentPassword, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    res.status(401).json({ error: "invalid_credentials" });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.newPassword) } });
  await prisma.event.create({ data: { type: "user.password_changed", payload: { userId: user.id } } });
  res.json({ ok: true });
});
