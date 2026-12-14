import type { Metadata } from "next";
import Link from "next/link";
import { LeadIntake } from "@/components/lead-intake";

export const metadata: Metadata = { title: "New lead | Chhaano" };

// The frame (sidebar, background) is intake/layout.tsx, which reuses the dashboard's.
export default function IntakePage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Walk-in, phone call or portal enquiry</p>
          <h1 className="dash-h1">
            Add a <em>lead</em>
          </h1>
          <p className="dash-lede">
            Each lead is checked for a real mobile number, repeats and junk before the WhatsApp agent says hello. Leads without
            WhatsApp opt-in are saved but never messaged.
          </p>
        </div>
        <Link href="/dashboard/uploads" className="dash-btn">
          Have a sheet? Upload a list
        </Link>
      </div>
      <LeadIntake />
    </main>
  );
}
