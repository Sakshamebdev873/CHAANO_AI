"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { login } from "../actions";
import { AuthField, FormError, SubmitButton } from "../auth-shell";
import { type AuthState, initialAuthState } from "../auth-state";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/dashboard";
  const [state, action, pending] = useActionState<AuthState, FormData>(login, initialAuthState);
  const [showPassword, setShowPassword] = useState(false);
  const err = state.fieldErrors;

  return (
    <form action={action} noValidate className="auth-form">
      <input type="hidden" name="next" value={next} />
      <FormError message={state.error} />
      <AuthField id="email" label="Email" error={err.email}>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@yourfirm.in"
          required
          defaultValue={state.values.email}
          aria-invalid={err.email ? true : undefined}
          aria-describedby={err.email ? "email-error" : undefined}
          className="auth-input"
        />
      </AuthField>
      <AuthField id="password" label="Password" error={err.password}>
        <div className="auth-pw">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            aria-invalid={err.password ? true : undefined}
            aria-describedby={err.password ? "password-error" : undefined}
            className="auth-input"
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </AuthField>
      <SubmitButton pending={pending} idle="Log in" busy="Logging in…" />
    </form>
  );
}
