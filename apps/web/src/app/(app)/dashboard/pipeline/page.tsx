import type { Metadata } from "next";
import Link from "next/link";
import { PipelineBoard } from "@/components/pipeline-board";

export const metadata: Metadata = { title: "Pipeline | Chhaano" };

export default function PipelinePage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Every lead, by where it stands</p>
          <h1 className="dash-h1">Pipeline</h1>
        </div>
        <Link href="/dashboard/leads" className="dash-btn">
          List view
        </Link>
      </div>
      <PipelineBoard />
      <p className="text-sm text-soft">The WhatsApp agent moves leads from stage to stage on its own. Open a card to see why.</p>
    </main>
  );
}
