"use client";

import Link from "next/link";
import { useState } from "react";
import type { EscalationRow, FunnelStats, Scope } from "@/lib/api";
import { dueText, nf, usePoll } from "@/lib/use-poll";
import { JUNK_TEXT } from "./lead-labels";

const SCOPES: [Scope, string][] = [
  ["all", "All leads"],
  ["real", "Real"],
  ["simulated", "Simulated 500"],
];

export function ScopeToggle({ scope, onChange }: { scope: Scope; onChange: (s: Scope) => void }) {
  return (
    <div role="radiogroup" aria-label="Which leads" className="inline-flex rounded-full border border-line p-1 text-sm">
      {SCOPES.map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={scope === value}
          onClick={() => onChange(value)}
          className={`rounded-full px-4 py-1.5 transition-colors ${scope === value ? "bg-ink text-paper" : "text-soft hover:text-ink"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The Overview page: today's funnel, who needs a call, and where the leads and the junk came from. */
export function OverviewBoard() {
  const [scope, setScope] = useState<Scope>("all");
  const stats = usePoll<FunnelStats>(`/api/admin/stats?scope=${scope}`);
  const esc = usePoll<{ escalations: EscalationRow[] }>("/api/admin/escalations", 5000);

  const s = stats.data;
  const enquiries = s?.funnel.find((f) => f.key === "enquiries")?.value ?? 0;
  const hot = s?.tiers.HOT ?? 0;
  const top = Math.max(1, enquiries);
  const last = (s?.funnel.length ?? 0) - 1;
  const calls = esc.data?.escalations ?? [];
  const median = s?.escalations.medianAckMinutes;

  const kpis: [string, string, string][] = [
    ["Enquiries in", s ? nf.format(enquiries) : "–", s ? `${nf.format(s.duplicatesMerged)} repeats merged` : " "],
    ["Hot, sent to reps", s ? nf.format(hot) : "–", s && enquiries ? `${((hot / enquiries) * 100).toFixed(1)}% of enquiries` : " "],
    ["Site visits booked", s ? nf.format(s.visitsBooked) : "–", s ? `${nf.format(s.optedOut)} opted out` : " "],
    ["Median time to call", median != null ? `${median} min` : "–", s ? `${s.escalations.pending} waiting · ${s.escalations.escalated} with backup` : " "],
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <ScopeToggle scope={scope} onChange={setScope} />
        <p className="text-sm text-faint" aria-live="polite">
          {stats.error ? <span className="text-stop">{stats.error}</span> : s ? "Live · updates every 3 sec" : "Loading…"}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value, note]) => (
          <div key={label} className="dash-panel !p-5">
            <p className="text-sm text-soft">{label}</p>
            <p className="mt-2 font-display text-4xl leading-none tabular-nums">{value}</p>
            <p className="mt-3 text-sm text-soft">{note}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="dash-panel" aria-labelledby="funnel-t">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="funnel-t" className="text-xl font-medium tracking-tight">
              Enquiries in → buyers for the rep
            </h2>
          </div>
          <div className="mt-6 grid items-center gap-8 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]">
            <div>
              <p className="font-display text-7xl leading-[0.95] tabular-nums">
                {nf.format(enquiries)}
                <br />
                <span className="text-faint">→</span> {nf.format(hot)}
              </p>
              <p className="mt-4 text-sm leading-relaxed text-soft">
                {s ? `${nf.format(s.duplicatesMerged)} repeats merged and ${nf.format(s.tiers.JUNK)} junk removed before anyone picked up a phone.` : " "}
                {scope !== "real" && s && enquiries > 0 ? " Simulated leads are synthetic, scored with the same rubric." : ""}
              </p>
            </div>
            <ol className="space-y-3 text-sm" aria-label="Funnel">
              {(s?.funnel ?? []).map((step, i) => (
                <li key={step.key}>
                  <div className="flex justify-between gap-4">
                    <span className={i === last ? "font-medium" : "text-soft"}>{step.label}</span>
                    <span className="tabular-nums">{nf.format(step.value)}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-chip" aria-hidden>
                    <div
                      className={`h-2 rounded-full transition-[width] duration-700 ${i === last ? "bg-ink" : "bg-ink/35"}`}
                      style={{ width: `${Math.max(step.value > 0 ? 1.5 : 0, (step.value / top) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="dash-panel flex flex-col gap-3" aria-labelledby="calls-t">
          <div className="flex items-baseline justify-between">
            <h2 id="calls-t" className="text-xl font-medium tracking-tight">
              Needs a call <em>now</em>
            </h2>
            <Link href="/dashboard/queue" className="text-sm text-soft hover:text-ink">
              Call queue →
            </Link>
          </div>
          {calls.length === 0 ? (
            <p className="text-sm text-soft">{esc.data ? "Nobody is waiting. Every Hot lead has had a call." : "Loading…"}</p>
          ) : (
            calls.slice(0, 4).map((c) => {
              const due = dueText(c.dueAt);
              return (
                <Link
                  key={c.id}
                  href={`/dashboard/queue?lead=${c.lead.id}`}
                  className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors hover:bg-chip ${c.status === "ESCALATED" || due.late ? "border-stop/45" : "border-line"}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{c.lead.firstName ?? "No name"}</span>
                    <span className="block truncate text-sm text-soft">{c.lead.whyHot ?? `Score ${c.lead.leadScore ?? "–"}`}</span>
                  </span>
                  <span className="text-right text-sm">
                    <span className={`block ${due.late ? "text-stop" : ""}`}>{due.text}</span>
                    <span className="block text-soft">
                      {c.rep.name}
                      {c.rep.isBackup ? " (backup)" : ""}
                    </span>
                  </span>
                </Link>
              );
            })
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="dash-panel" aria-labelledby="src-t">
          <h2 id="src-t" className="text-xl font-medium tracking-tight">
            Where leads came from
          </h2>
          <p className="mt-1 text-sm text-soft">By first source. Stop paying for the ones that only bring junk.</p>
          <ul className="mt-5 space-y-3 text-sm">
            {(s?.junkBySource ?? []).slice(0, 6).map((r) => {
              const max = Math.max(1, ...(s?.junkBySource ?? []).map((x) => x.total));
              return (
                <li key={r.source}>
                  <div className="flex justify-between gap-4">
                    <span>{r.source}</span>
                    <span className="text-soft tabular-nums">
                      {nf.format(r.total)} · {nf.format(r.hot)} hot · {r.total ? Math.round((r.junk / r.total) * 100) : 0}% junk
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-chip" aria-hidden>
                    <div className="h-1.5 rounded-full bg-ink/45" style={{ width: `${(r.total / max) * 100}%` }} />
                  </div>
                </li>
              );
            })}
            {s && s.junkBySource.length === 0 ? <li className="text-soft">No leads yet.</li> : null}
          </ul>
        </section>

        <section className="dash-panel" aria-labelledby="junk-t">
          <h2 id="junk-t" className="text-xl font-medium tracking-tight">
            Why it was junk
          </h2>
          <p className="mt-1 text-sm text-soft">Caught by the number check, or by the WhatsApp agent, before any call.</p>
          <ul className="mt-4 divide-y divide-line text-sm">
            {(s?.junkByReason ?? []).map((r) => (
              <li key={r.reason} className="flex justify-between py-2.5">
                <span>{JUNK_TEXT[r.reason] ?? r.reason}</span>
                <span className="tabular-nums">{nf.format(r.count)}</span>
              </li>
            ))}
            {s && s.junkByReason.length === 0 ? <li className="py-2.5 text-soft">No junk yet.</li> : null}
          </ul>
        </section>
      </div>
    </>
  );
}
