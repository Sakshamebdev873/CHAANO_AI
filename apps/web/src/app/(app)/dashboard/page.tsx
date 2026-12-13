import type { Metadata } from "next";
import Link from "next/link";
import { OverviewBoard } from "@/components/overview-board";

export const metadata: Metadata = { title: "Overview | Chhaano" };

// The frame (sidebar, background) is dashboard/layout.tsx.
export default function OverviewPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Live funnel</p>
          <h1 className="dash-h1">
            Today at a <em>glance</em>
          </h1>
        </div>
        <div className="flex flex-wrap gap-3">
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
