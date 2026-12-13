import type { Metadata } from "next";
import { Suspense } from "react";
import { AsideTitle, AuthShell, SieveDemo } from "../auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in | Chhaano" };

export default function LoginPage() {
  return (
    <AuthShell
      kicker="Welcome back"
      title="Log in"
      intro="Your dashboard has your leads' phone numbers, so it's behind your account."
      aside={
        <>
          <AsideTitle kicker="Chhaano means to sieve" plain="Sort 500 property leads down to the buyers" accent="worth a call." />
          <SieveDemo />
        </>
      }
      switchText="New to Chhaano?"
      switchHref="/signup"
      switchLabel="Create an account"
    >
      {/* useSearchParams reads the request, so the form streams in behind a boundary. */}
      <Suspense fallback={<div style={{ height: 260 }} />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
