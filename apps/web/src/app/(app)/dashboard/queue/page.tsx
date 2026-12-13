import type { Metadata } from "next";
import { Suspense } from "react";
import { CallQueue } from "@/components/call-queue";

export const metadata: Metadata = { title: "Call queue | Chhaano" };

export default function QueuePage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Hot leads waiting on a rep</p>
          <h1 className="dash-h1">
            Call these <em>first</em>
          </h1>
        </div>
      </div>
      {/* Reads ?lead= from the URL, so it renders inside Suspense. */}
      <Suspense fallback={<p className="text-faint">Loading the queue…</p>}>
        <CallQueue />
      </Suspense>
    </main>
  );
}
