"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkPassword, clearFailures, isLockedOut, recordFailure, safeNextPath } from "@/lib/password";
import { createSession, deleteSession } from "@/lib/session";

export interface LoginState {
  error: string | null;
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const ip = await clientIp();
  if (isLockedOut(ip)) return { error: "Too many wrong tries. Wait 10 minutes, then try again." };

  let ok: boolean;
  try {
    ok = checkPassword(String(formData.get("password") ?? ""));
  } catch {
    return { error: "Login isn't set up yet: DASHBOARD_PASSWORD is missing on the server." };
  }
  if (!ok) {
    recordFailure(ip);
    await new Promise((r) => setTimeout(r, 500)); // slow down guessing
    return { error: "That password isn't right." };
  }

  clearFailures(ip);
  await createSession();
  redirect(safeNextPath(formData.get("next")));
}

export async function logout(): Promise<void> {
  await deleteSession();
  redirect("/login");
}
