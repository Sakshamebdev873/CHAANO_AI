import type { Metadata } from "next";
import { AsideTitle, AuthShell } from "../auth-shell";
import { CheckTrace } from "./check-trace";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create an account | Chhaano" };

export default function SignupPage() {
  return (
    <AuthShell
      kicker="For your sales team"
      title="Create an account"
      intro="One account per person on your sales team. You'll land on the dashboard when you're done."
      aside={
        <>
          <AsideTitle kicker="What every lead goes through" plain="Four checks before the WhatsApp agent" accent="says hello." />
          <CheckTrace />
        </>
      }
      switchText="Already have an account?"
      switchHref="/login"
      switchLabel="Log in"
    >
      <SignupForm />
    </AuthShell>
  );
}
