"use server";

import { passwordChangeSchema, profileSchema, type UserProfile } from "@chhaano/shared";
import { refresh } from "next/cache";
import { serverPost } from "@/lib/server-api";
import { createSession, requireSession } from "@/lib/session";
import type { FormState } from "./form-state";

const API_DOWN = "Can't reach the Chhaano API right now. Try again in a minute.";

/** Change your display name. The session cookie carries the name, so it is re-issued too. */
export async function updateName(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireSession();
  const parsed = profileSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check your name." };

  let res;
  try {
    res = await serverPost(`/api/auth/users/${encodeURIComponent(me.id)}`, parsed.data, "PATCH");
  } catch {
    return { ok: false, error: API_DOWN };
  }
  if (res.status !== 200) return { ok: false, error: res.status === 404 ? "Your account wasn't found. Log in again." : API_DOWN };

  const user = res.body.user as UserProfile;
  await createSession({ id: user.id, name: user.name });
  refresh(); // the sidebar shows the name
  return { ok: true, error: null, message: "Name saved." };
}

/** Change your password. Needs the current one, so a borrowed open laptop can't lock you out. */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireSession();
  const parsed = passwordChangeSchema.safeParse({ currentPassword: formData.get("currentPassword"), newPassword: formData.get("newPassword") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the passwords." };
  if (parsed.data.newPassword !== formData.get("confirmPassword")) return { ok: false, error: "The two new passwords don't match." };

  let res;
  try {
    res = await serverPost(`/api/auth/users/${encodeURIComponent(me.id)}/password`, parsed.data);
  } catch {
    return { ok: false, error: API_DOWN };
  }
  if (res.status === 401) return { ok: false, error: "Your current password isn't right." };
  if (res.status !== 200) return { ok: false, error: API_DOWN };
  return { ok: true, error: null, message: "Password changed." };
}
