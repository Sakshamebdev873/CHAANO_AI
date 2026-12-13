import type { Metadata } from "next";
import { LeadIntake } from "@/components/lead-intake";
import Link from "next/link";

export const metadata: Metadata = { title: "Add a lead | Chhaano" };

export default function IntakePage() {
  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
      <section className="pt-12 sm:pt-16">
        <h1 className="font-display text-5xl leading-[1.05] sm:text-6xl">Add a lead</h1>
        <p className="mt-4 max-w-[60ch] text-base leading-relaxed text-soft">
          Every lead is checked for a real mobile number, duplicates and junk before the WhatsApp agent says hello. Leads
          without WhatsApp opt-in are saved but never messaged.
        </p>
        <LeadIntake />
      </section>

      <p className="mt-20 border-t border-line pt-8 text-soft">
        Have a broker&apos;s Excel sheet?{" "}
        <Link href="/dashboard" className="text-ink underline underline-offset-4">
          Upload it from the dashboard
        </Link>
        .
      </p>
    </main>
  );
}
