import type { Metadata } from "next";
import Link from "next/link";
import { OverviewBoard } from "@/components/overview-board";

export const metadata: Metadata = { title: "Overview | Chhaano" };

// The frame (sidebar, top bar, background) is dashboard/layout.tsx.
export default function OverviewPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Overview</h1>
          <p className="dash-sub">Every enquiry, from the first message to the rep&apos;s call. Updates on its own.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/uploads" className="dash-btn">
            Upload a list
          </Link>
          <Link href="/dashboard/queue" className="dash-btn dash-btn-pri">
            Open call queue
          </Link>
        </div>
      </div>
      <OverviewBoard />
    </main>
  );
}
