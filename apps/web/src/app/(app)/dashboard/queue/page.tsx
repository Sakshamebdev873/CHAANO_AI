import type { Metadata } from "next";
import { CallQueue } from "@/components/call-queue";

export const metadata: Metadata = { title: "Call queue | Chhaano" };

export default function QueuePage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Call queue</h1>
          <p className="dash-sub">Hot leads waiting on a rep. Call, then mark it called.</p>
        </div>
      </div>
      <CallQueue />
    </main>
  );
}
