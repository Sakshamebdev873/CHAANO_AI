"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { Field, inputClass } from "@/components/field";
import { login } from "../actions";
import { FormError, SubmitButton } from "../auth-shell";
import { type AuthState, initialAuthState } from "../auth-state";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/dashboard";
  const [state, action, pending] = useActionState<AuthState, FormData>(login, initialAuthState);
  const err = state.fieldErrors;

  return (
    <form action={action} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="next" value={next} />
      <FormError message={state.error} />
      <Field id="email" label="Email" error={err.email}>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.values.email}
          aria-invalid={err.email ? true : undefined}
          aria-describedby={err.email ? "email-error" : undefined}
          className={inputClass}
        />
      </Field>
      <Field id="password" label="Password" error={err.password}>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={err.password ? true : undefined}
          aria-describedby={err.password ? "password-error" : undefined}
          className={inputClass}
        />
      </Field>
      <SubmitButton pending={pending} idle="Log in" busy="Logging in…" />
    </form>
  );
}
