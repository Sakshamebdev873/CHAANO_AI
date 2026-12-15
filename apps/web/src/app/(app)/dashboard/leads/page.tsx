import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LeadsTable } from "@/components/leads-table";

export const metadata: Metadata = { title: "Leads | Chhaano" };

export default function LeadsPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Leads</h1>
          <p className="dash-sub">Every buyer, newest first. Repeat enquiries from the same number are merged into one lead.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/pipeline" className="dash-btn">
            Board view
          </Link>
          <Link href="/intake" className="dash-btn dash-btn-pri">
            New lead
          </Link>
        </div>
      </div>
      {/* Reads ?q= and ?source= from the URL, so it renders inside Suspense. */}
      <Suspense fallback={<p className="text-faint">Loading leads…</p>}>
        <LeadsTable />
      </Suspense>
    </main>
  );
}
