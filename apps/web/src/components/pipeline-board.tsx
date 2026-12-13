"use client";

import Link from "next/link";
import type { FunnelStats, LeadRow } from "@/lib/api";
import { ago, nf, usePoll } from "@/lib/use-poll";
import { JUNK_TEXT } from "./lead-labels";

const COLUMNS: { stage: string; title: string; hint: string; tone?: "hot" | "junk" }[] = [
  { stage: "NEW", title: "New", hint: "Agent says hi first" },
  { stage: "CONTACTED", title: "Contacted", hint: "Waiting for a reply" },
  { stage: "QUALIFYING", title: "Qualifying", hint: "Chatting on WhatsApp" },
  { stage: "HOT_HANDED_OFF", title: "With rep", hint: "Rep must call now", tone: "hot" },
  { stage: "VISIT_BOOKED", title: "Visit booked", hint: "Site visit fixed" },
  { stage: "WARM", title: "Nurture", hint: "Agent follows up later" },
  { stage: "COLD", title: "Re-score later", hint: "Not buying soon" },
  { stage: "JUNK", title: "Junk", hint: "Never reached a rep", tone: "junk" },
];

const SHOW = 4;

/** Every lead by where it stands. The agent moves leads between stages on its own. */
export function PipelineBoard() {
  const stats = usePoll<FunnelStats>("/api/admin/stats?scope=all", 5000);
  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid grid-flow-col auto-cols-[minmax(210px,1fr)] gap-3">
        {COLUMNS.map((c) => (
          <Column key={c.stage} col={c} count={stats.data ? (stats.data.stages[c.stage] ?? 0) : null} />
        ))}
      </div>
    </div>
  );
}

function Column({ col, count }: { col: (typeof COLUMNS)[number]; count: number | null }) {
  const leads = usePoll<{ leads: LeadRow[] }>(`/api/admin/leads?stage=${col.stage}&limit=${SHOW}`, 10_000);
  const rows = leads.data?.leads;
  const box =
    col.tone === "hot" ? "border-white/30 bg-white/[0.06]" : col.tone === "junk" ? "border-dashed border-stop/35 bg-black/30" : "border-white/10 bg-[rgba(20,20,20,0.55)]";

  return (
    <section aria-labelledby={`col-${col.stage}`} className={`flex min-w-0 flex-col gap-2.5 rounded-[20px] border p-3 backdrop-blur ${box}`}>
      <div className="px-1">
        <h2 id={`col-${col.stage}`} className={`flex justify-between text-sm font-medium ${col.tone === "junk" ? "text-stop" : ""}`}>
          <span>{col.title}</span>
          <span className={col.tone === "junk" ? "" : "text-soft"}>{count == null ? "–" : nf.format(count)}</span>
        </h2>
        <p className="mt-0.5 text-xs text-soft">{col.hint}</p>
      </div>

      {!rows ? (
        <p className="px-1 text-sm text-faint">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="px-1 text-sm text-soft">Empty</p>
      ) : (
        rows.map((l) => (
          <Link
            key={l.id}
            href={`/dashboard/leads/${l.id}`}
            className={`block rounded-2xl px-3 py-2.5 text-[13px] transition-colors ${col.tone === "hot" ? "bg-ink text-paper hover:bg-white" : "border border-line bg-[#0e0e0e] hover:border-white/30"}`}
          >
            <span className="flex justify-between gap-2">
              <b className="truncate text-sm font-medium">{l.firstName ?? "No name"}</b>
              {l.leadScore != null ? <span className="tabular-nums">{l.leadScore}</span> : null}
            </span>
            <span className={`mt-0.5 block truncate ${col.tone === "hot" ? "text-black/60" : "text-soft"}`}>
              {col.tone === "junk" && l.junkReason
                ? (JUNK_TEXT[l.junkReason] ?? l.junkReason)
                : [l.bhk && `${l.bhk} BHK`, l.budget, l.visitSlotText].filter(Boolean).join(" · ") || (l.sources[0] ?? "")}
            </span>
            <span className={`mt-1 block ${col.tone === "hot" ? "text-black/60" : "text-faint"}`}>{ago(l.createdAt)}</span>
          </Link>
        ))
      )}

      {count != null && rows && count > rows.length ? (
        <Link href="/dashboard/leads" className="px-1 text-xs text-soft hover:text-ink">
          + {nf.format(count - rows.length)} more in Leads
        </Link>
      ) : null}
    </section>
  );
}
