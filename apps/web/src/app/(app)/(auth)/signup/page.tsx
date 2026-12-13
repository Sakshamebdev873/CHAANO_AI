import type { Metadata } from "next";
import { AuthShell } from "../auth-shell";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create an account | Chhaano" };

export default function SignupPage() {
  return (
    <AuthShell
      title="Create an account"
      intro="One account per person on your sales team. You'll land on the dashboard when you're done."
      switchText="Already have an account?"
      switchHref="/login"
      switchLabel="Log in"
    >
      <SignupForm />
    </AuthShell>
  );
}
