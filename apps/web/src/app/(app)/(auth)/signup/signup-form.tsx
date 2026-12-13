"use client";

import { useActionState, useState } from "react";
import { signup } from "../actions";
import { AuthField, FormError, SubmitButton } from "../auth-shell";
import { type AuthState, initialAuthState } from "../auth-state";

// Length only: the server's rule is "at least 8 characters".
const METER = [
  { width: 0, color: "transparent", text: "" },
  { width: 30, color: "#8c8c8c", text: "Too short" },
  { width: 66, color: "#c4c4c4", text: "Good" },
  { width: 100, color: "#ffffff", text: "Strong" },
];

export function SignupForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(signup, initialAuthState);
  const [pwLength, setPwLength] = useState(0);
  const err = state.fieldErrors;
  const a11y = (name: string, extra?: string) => {
    const ids = [err[name] ? `${name}-error` : null, extra ?? null].filter(Boolean).join(" ");
    return { "aria-invalid": err[name] ? true : undefined, "aria-describedby": ids || undefined };
  };
  const meter = METER[pwLength === 0 ? 0 : pwLength < 8 ? 1 : pwLength < 12 ? 2 : 3];

  return (
    <form action={action} noValidate className="auth-form">
      <FormError message={state.error} />
      <AuthField id="name" label="Your name" error={err.name}>
        <input id="name" name="name" autoComplete="name" required defaultValue={state.values.name} className="auth-input" {...a11y("name")} />
      </AuthField>
      <AuthField id="email" label="Work email" error={err.email}>
        <input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values.email} className="auth-input" {...a11y("email")} />
      </AuthField>
      <AuthField id="password" label="Password" hint="(at least 8 characters)" error={err.password}>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          onInput={(e) => setPwLength(e.currentTarget.value.length)}
          className="auth-input"
          {...a11y("password", "password-meter")}
        />
        <div id="password-meter" className="auth-meter" aria-live="polite">
          <div>
            <div style={{ width: `${meter.width}%`, background: meter.color }} />
          </div>
          <span>{meter.text}</span>
        </div>
      </AuthField>
      <AuthField id="teamCode" label="Team code" error={err.teamCode}>
        <input id="teamCode" name="teamCode" autoComplete="off" required className="auth-input auth-mono" {...a11y("teamCode", "teamCode-help")} />
        {!err.teamCode ? (
          <p id="teamCode-help" className="auth-help">
            Everyone on your team sees the same leads. Get the code from whoever set up Chhaano.
          </p>
        ) : null}
      </AuthField>
      <SubmitButton pending={pending} idle="Create account" busy="Creating account…" />
    </form>
  );
}
