import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in | Chhaano" };

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-md px-5 pt-16 pb-24 sm:pt-24">
      <h1 className="font-display text-5xl leading-none">Log in</h1>
      <p className="mt-4 leading-relaxed text-soft">
        The dashboard shows your leads&apos; phone numbers, so it needs the dashboard password.
      </p>
      {/* useSearchParams reads the request, so it streams in behind a boundary. */}
      <Suspense fallback={<div className="mt-8 h-32" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
