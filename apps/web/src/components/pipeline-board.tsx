"use client";

import { bhkLabel } from "@chhaano/shared";
import Link from "next/link";
import type { FunnelStats, LeadRow } from "@/lib/api";
import { ago, nf, usePoll } from "@/lib/use-poll";
import { whyText } from "./lead-labels";

const COLUMNS: { stage: string; title: string; hint: string; tone?: "hot" | "junk" }[] = [
  { stage: "NEW", title: "New", hint: "Agent says hi first" },
  { stage: "CONTACTED", title: "Contacted", hint: "Waiting for a reply" },
  { stage: "QUALIFYING", title: "Qualifying", hint: "Chatting on WhatsApp" },
  { stage: "HOT_HANDED_OFF", title: "With rep", hint: "Rep must call now", tone: "hot" },
  { stage: "VISIT_BOOKED", title: "Visit booked", hint: "Site visit fixed" },
  { stage: "WARM", title: "Nurture", hint: "Agent follows up later" },
  { stage: "COLD", title: "Cold", hint: "Not buying soon" },
  { stage: "JUNK", title: "Junk", hint: "Never reached a rep", tone: "junk" },
  { stage: "OPTOUT", title: "Opted out", hint: "Said stop: no more messages", tone: "junk" },
];

const SHOW = 4;

/** Every lead by where it stands (B): one column per stage, its count, and the newest leads in it. */
export function PipelineBoard() {
  const stats = usePoll<FunnelStats>("/api/admin/stats?scope=all", 5000);
  return (
    <div className="dash-scroll pb-2">
      <div className="grid grid-flow-col auto-cols-[minmax(200px,1fr)] gap-3">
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

  return (
    <section aria-labelledby={`col-${col.stage}`} className={`dash-c flex min-w-0 flex-col ${col.tone === "hot" ? "!border-white/25" : col.tone === "junk" ? "!border-[rgba(255,143,128,0.3)]" : ""}`}>
      <div className="border-b border-line px-3 py-2.5">
        <h2 id={`col-${col.stage}`} className={`flex items-baseline justify-between gap-2 text-[13px] font-semibold ${col.tone === "junk" ? "dash-err" : ""}`}>
          <span>{col.title}</span>
          <span className="font-mono text-[12px] font-normal text-faint">{count == null ? "–" : nf.format(count)}</span>
        </h2>
        <p className="mt-0.5 text-[12px] text-faint">{col.hint}</p>
      </div>

      <div className="grid gap-1.5 p-2">
        {!rows ? (
          <p className="px-1 py-1 text-[13px] text-faint">{leads.error ? <span className="dash-err">{leads.error}</span> : "Loading…"}</p>
        ) : rows.length === 0 ? (
          <p className="px-1 py-1 text-[13px] text-faint">Empty</p>
        ) : (
          rows.map((l) => (
            <Link
              key={l.id}
              href={`/dashboard/leads/${l.id}`}
              className={`block rounded-[9px] border px-2.5 py-2 text-[12.5px] transition-colors ${
                col.tone === "hot" ? "border-transparent bg-ink text-paper hover:bg-white" : "border-line bg-white/[0.02] hover:border-white/25"
              }`}
            >
              <span className="flex justify-between gap-2">
                <b className="truncate text-[13px] font-medium">{l.firstName ?? "No name"}</b>
                {l.leadScore != null ? <span className="font-mono">{l.leadScore}</span> : null}
              </span>
              <span className={`mt-0.5 block truncate ${col.tone === "hot" ? "text-black/60" : "text-soft"}`}>
                {col.tone === "junk" ? whyText(l) : [l.bhk && bhkLabel(l.bhk), l.budget, l.visitSlotText].filter(Boolean).join(" · ") || (l.sources[0] ?? "")}
              </span>
              <span className={`mt-0.5 block ${col.tone === "hot" ? "text-black/55" : "text-faint"}`}>{ago(l.createdAt)}</span>
            </Link>
          ))
        )}
        {count != null && rows && count > rows.length ? (
          <Link href="/dashboard/leads" className="px-1 pt-1 text-[12px] text-faint hover:text-ink">
            + {nf.format(count - rows.length)} more in Leads
          </Link>
        ) : null}
      </div>
    </section>
  );
}
