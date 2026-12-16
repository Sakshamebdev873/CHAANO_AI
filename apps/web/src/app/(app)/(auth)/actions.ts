"use server";

import { loginSchema, type PublicUser, signupSchema } from "@chhaano/shared";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  accountKey,
  checkSignupCode,
  clearFailures,
  clientIpFrom,
  ipKey,
  isLockedOut,
  recordFailure,
  safeNextPath,
  TEAM_CODE_KEY,
} from "@/lib/login-guard";
import { serverPost } from "@/lib/server-api";
import { createSession, deleteSession } from "@/lib/session";
import type { AuthState } from "./auth-state";

const LOCKED = "Too many failed tries. Wait 10 minutes, then try again.";
const API_DOWN = "Can't reach the Chhaano API right now. Try again in a minute.";
const blank = { error: null, fieldErrors: {}, values: {} } satisfies AuthState;

/** The lockout key for this client's IP, or none when no trusted proxy tells us the IP. */
async function ipKeys(): Promise<string[]> {
  const ip = clientIpFrom((await headers()).get("x-forwarded-for"));
  return ip ? [ipKey(ip)] : [];
}

const lockedOut = (keys: string[]) => keys.some((k) => isLockedOut(k));

const slow = () => new Promise((r) => setTimeout(r, 400)); // makes guessing slower

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = { email: String(formData.get("email") ?? "") };
  // Per IP and per account: changing the IP (or a forged X-Forwarded-For) on every try doesn't reset the account's count.
  const keys = [...(await ipKeys()), accountKey(values.email)];
  if (lockedOut(keys)) return { ...blank, values, error: LOCKED };

  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { ...blank, values, fieldErrors: fieldErrors(parsed.error.issues) };

  let res;
  try {
    res = await serverPost("/api/auth/login", parsed.data);
  } catch {
    return { ...blank, values, error: API_DOWN };
  }
  if (res.status !== 200) {
    if (res.status !== 401) return { ...blank, values, error: API_DOWN };
    for (const k of keys) recordFailure(k);
    await slow();
    return { ...blank, values, error: "That email or password isn't right." };
  }

  for (const k of keys) clearFailures(k);
  const user = res.body.user as PublicUser;
  await createSession({ id: user.id, name: user.name });
  redirect(safeNextPath(formData.get("next")));
}

export async function signup(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = { name: String(formData.get("name") ?? ""), email: String(formData.get("email") ?? "") };
  const keys = [...(await ipKeys()), TEAM_CODE_KEY];
  if (lockedOut(keys)) return { ...blank, values, error: LOCKED };

  const code = checkSignupCode(String(formData.get("teamCode") ?? ""));
  if (code === "closed") return { ...blank, values, error: "Signups are closed: no team code is set on the server (SIGNUP_CODE)." };

  const parsed = signupSchema.safeParse({ name: formData.get("name"), email: formData.get("email"), password: formData.get("password") });
  const errors = parsed.success ? {} : fieldErrors(parsed.error.issues);
  if (code === "wrong") {
    errors.teamCode = "That team code isn't right. Ask whoever set up Chhaano for it.";
    for (const k of keys) recordFailure(k);
    await slow();
  }
  if (!parsed.success || code !== "ok") return { ...blank, values, fieldErrors: errors };

  let res;
  try {
    res = await serverPost("/api/auth/signup", parsed.data);
  } catch {
    return { ...blank, values, error: API_DOWN };
  }
  if (res.status === 409) {
    return { ...blank, values, fieldErrors: { email: "An account with this email already exists. Log in instead." } };
  }
  if (res.status !== 201) return { ...blank, values, error: API_DOWN };

  // The shared team-code counter stays: one good signup must not reset someone else's guessing.
  for (const k of keys) if (k !== TEAM_CODE_KEY) clearFailures(k);
  const user = res.body.user as PublicUser;
  await createSession({ id: user.id, name: user.name });
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  await deleteSession();
  redirect("/login");
}
