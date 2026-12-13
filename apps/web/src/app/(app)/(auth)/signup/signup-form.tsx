"use client";

import { useActionState } from "react";
import { Field, inputClass } from "@/components/field";
import { signup } from "../actions";
import { FormError, SubmitButton } from "../auth-shell";
import { type AuthState, initialAuthState } from "../auth-state";

export function SignupForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(signup, initialAuthState);
  const err = state.fieldErrors;
  const a11y = (name: string) => ({
    "aria-invalid": err[name] ? true : undefined,
    "aria-describedby": err[name] ? `${name}-error` : undefined,
  });

  return (
    <form action={action} noValidate className="mt-8 grid gap-5">
      <FormError message={state.error} />
      <Field id="name" label="Your name" error={err.name}>
        <input id="name" name="name" autoComplete="name" required defaultValue={state.values.name} className={inputClass} {...a11y("name")} />
      </Field>
      <Field id="email" label="Work email" error={err.email}>
        <input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values.email} className={inputClass} {...a11y("email")} />
      </Field>
      <Field id="password" label="Password" hint="(at least 8 characters)" error={err.password}>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} className={inputClass} {...a11y("password")} />
      </Field>
      <Field id="teamCode" label="Team code" error={err.teamCode}>
        <input id="teamCode" name="teamCode" autoComplete="off" required className={`${inputClass} font-mono`} {...a11y("teamCode")} />
        {!err.teamCode ? (
          <p className="mt-1.5 text-sm text-soft">Everyone on your team sees the same leads. Get the code from whoever set up Chhaano.</p>
        ) : null}
      </Field>
      <SubmitButton pending={pending} idle="Create account" busy="Creating account…" />
    </form>
  );
}
