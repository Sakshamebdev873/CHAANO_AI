"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { inputClass } from "@/components/field";
import { type LoginState, login } from "./actions";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/dashboard";
  const [state, action, pending] = useActionState<LoginState, FormData>(login, { error: null });

  return (
    <form action={action} className="mt-8 grid gap-5">
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="password" className="text-sm font-medium">
          Dashboard password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "password-error" : undefined}
          className={inputClass}
        />
        {state.error ? (
          <p id="password-error" role="alert" className="mt-1.5 text-sm text-stop">
            {state.error}
          </p>
        ) : null}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="justify-self-start rounded-full bg-ink px-7 py-3 font-medium text-paper transition-opacity hover:opacity-85 disabled:opacity-50"
      >
        {pending ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
}
