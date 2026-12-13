import type { Metadata } from "next";
import Link from "next/link";
import { LeadsTable } from "@/components/leads-table";

export const metadata: Metadata = { title: "Leads | Chhaano" };

export default function LeadsPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Every buyer, repeats merged</p>
          <h1 className="dash-h1">Leads</h1>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/dashboard/pipeline" className="dash-btn">
            Board view
          </Link>
          <Link href="/intake" className="dash-btn dash-btn-pri">
            + New lead
          </Link>
        </div>
      </div>
      <LeadsTable />
    </main>
  );
}
