import Link from "next/link";
import type { ReactNode } from "react";

/** Shared frame for /login and /signup: title, one line of context, the form, and the way to the other screen. */
export function AuthShell({
  title,
  intro,
  children,
  switchText,
  switchHref,
  switchLabel,
}: {
  title: string;
  intro: string;
  children: ReactNode;
  switchText: string;
  switchHref: string;
  switchLabel: string;
}) {
  return (
    <main className="mx-auto max-w-md px-5 pt-16 pb-24 sm:pt-24">
      <h1 className="font-display text-5xl leading-none">{title}</h1>
      <p className="mt-4 leading-relaxed text-soft">{intro}</p>
      {children}
      <p className="mt-10 border-t border-line pt-6 text-soft">
        {switchText}{" "}
        <Link href={switchHref} className="font-medium text-ink underline underline-offset-4">
          {switchLabel}
        </Link>
      </p>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-chip p-3 text-sm text-stop">
      {message}
    </p>
  );
}

export function SubmitButton({ pending, idle, busy }: { pending: boolean; idle: string; busy: string }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-full bg-ink px-7 py-3 font-medium text-paper transition-opacity hover:opacity-85 disabled:opacity-50"
    >
      {pending ? busy : idle}
    </button>
  );
}
