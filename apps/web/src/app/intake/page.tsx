import type { Metadata } from "next";
import { LeadIntake } from "@/components/lead-intake";
import { UploadPanel } from "@/components/upload-panel";

export const metadata: Metadata = { title: "Add leads · Chhaano" };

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

      <section className="mt-20 border-t border-line pt-12">
        <h2 className="font-display text-4xl leading-tight">Upload a broker&apos;s list</h2>
        <p className="mt-3 max-w-[60ch] leading-relaxed text-soft">
          Drop the Excel or CSV export from 99acres, MagicBricks or your own sheet. Repeat numbers inside the file and
          numbers you already have are merged into one lead.
        </p>
        <UploadPanel />
      </section>
    </main>
  );
}
