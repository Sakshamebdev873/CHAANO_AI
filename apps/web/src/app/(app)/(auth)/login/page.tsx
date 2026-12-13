import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "../auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in | Chhaano" };

export default function LoginPage() {
  return (
    <AuthShell
      title="Log in"
      intro="Your dashboard has your leads' phone numbers, so it's behind your account."
      switchText="New to Chhaano?"
      switchHref="/signup"
      switchLabel="Create an account"
    >
      {/* useSearchParams reads the request, so the form streams in behind a boundary. */}
      <Suspense fallback={<div className="mt-8 h-64" />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
