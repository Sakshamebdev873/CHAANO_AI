import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { LiveBoard } from "@/components/live-board";
import { UploadPanel } from "@/components/upload-panel";

export const metadata: Metadata = { title: "Dashboard | Chhaano" };

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

// The frame (background, header, log out) is dashboard/layout.tsx.
export default function DashboardPage() {
  return (
    <main className="dash-wrap dash-main">
      <div className="dash-in">
        <p className="dash-kicker">Live funnel</p>
        <h1 className="dash-h1">Dashboard</h1>
      </div>

      <div className="dash-panel dash-in" style={delay(100)}>
        <LiveBoard />
      </div>

      <section className="dash-panel dash-in" style={delay(200)} aria-labelledby="upload-title">
        <h2 id="upload-title" className="dash-h2">
          Upload a broker&apos;s <em>list</em>
        </h2>
        <p className="dash-lede">
          Drop the Excel or CSV export from 99acres, MagicBricks or your own sheet. Repeat numbers inside the file and
          numbers you already have are merged into one lead.
        </p>
        <UploadPanel />
      </section>
    </main>
  );
}
