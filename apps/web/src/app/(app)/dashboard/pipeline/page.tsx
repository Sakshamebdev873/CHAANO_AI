import type { Metadata } from "next";
import Link from "next/link";
import { PipelineBoard } from "@/components/pipeline-board";

export const metadata: Metadata = { title: "Pipeline | Chhaano" };

export default function PipelinePage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Pipeline</h1>
          <p className="dash-sub">Every lead by where it stands. The WhatsApp agent moves leads between stages on its own; open one to see why.</p>
        </div>
        <Link href="/dashboard/leads" className="dash-btn">
          List view
        </Link>
      </div>
      <PipelineBoard />
    </main>
  );
}
