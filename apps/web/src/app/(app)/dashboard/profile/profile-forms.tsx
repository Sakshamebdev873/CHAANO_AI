"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { changePassword, updateName } from "./actions";
import { initialFormState } from "./form-state";

const field = "dash-input w-full";
const label = "block text-[12.5px] text-soft";

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(updateName, initialFormState);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <form action={action} className="grid gap-4">
      <label className="grid gap-1.5">
        <span className={label}>Your name</span>
        <input name="name" defaultValue={name} required maxLength={80} autoComplete="name" className={field} aria-invalid={state.error ? true : undefined} />
      </label>
      {state.error ? (
        <p role="alert" className="dash-err text-[13px]">
          {state.error}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={pending} className="dash-btn dash-btn-pri">
          {pending ? "Saving…" : "Save name"}
        </button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, initialFormState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message);
      form.current?.reset();
    }
  }, [state]);

  return (
    <form ref={form} action={action} className="grid gap-4">
      <label className="grid gap-1.5">
        <span className={label}>Current password</span>
        <input name="currentPassword" type="password" required autoComplete="current-password" className={field} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5">
          <span className={label}>New password</span>
          <input name="newPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={field} />
        </label>
        <label className="grid gap-1.5">
          <span className={label}>New password again</span>
          <input name="confirmPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password" className={field} />
        </label>
      </div>
      <p className="dash-note">At least 8 characters.</p>
      {state.error ? (
        <p role="alert" className="dash-err text-[13px]">
          {state.error}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={pending} className="dash-btn dash-btn-pri">
          {pending ? "Changing…" : "Change password"}
        </button>
      </div>
    </form>
  );
}
