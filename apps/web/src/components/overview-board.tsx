"use client";

import Link from "next/link";
import { useState } from "react";
import { type EscalationRow, type FunnelStats, type Scope, durationText } from "@/lib/api";
import { timeLeft } from "@/lib/time-left";
import { nf, useNow, usePoll } from "@/lib/use-poll";
import { JUNK_TEXT } from "./lead-labels";

const SCOPES: [Scope, string][] = [
  ["all", "All"],
  ["real", "Real"],
  ["simulated", "Simulated"],
];

/** A source whose junk share is at or above this is flagged in the Sources table. */
export const JUNK_FLAG = 0.35;

export function ScopeToggle({ scope, onChange }: { scope: Scope; onChange: (s: Scope) => void }) {
  return (
    <div role="radiogroup" aria-label="Which leads" className="dash-seg">
      {SCOPES.map(([value, label]) => (
        <button key={value} type="button" role="radio" aria-checked={scope === value} onClick={() => onChange(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");

/** The Overview page (B): KPI strip, who needs a call now, the funnel, sources and junk. */
export function OverviewBoard() {
  const [scope, setScope] = useState<Scope>("all");
  const stats = usePoll<FunnelStats>(`/api/admin/stats?scope=${scope}`);
  const esc = usePoll<{ escalations: EscalationRow[] }>("/api/admin/escalations", 5000);
  const now = useNow();

  const s = stats.data;
  const v = (key: string) => s?.funnel.find((f) => f.key === key)?.value ?? 0;
  const enquiries = v("enquiries");
  const top = Math.max(1, enquiries);
  const last = (s?.funnel.length ?? 0) - 1;
  const calls = esc.data?.escalations ?? [];
  const median = s?.escalations.medianAckMinutes;

  const kpis: [string, string, string][] = [
    ["Enquiries in", s ? nf.format(enquiries) : "–", s ? `${nf.format(s.duplicatesMerged)} ${s.duplicatesMerged === 1 ? "repeat" : "repeats"} merged` : ""],
    ["Hot, sent to reps", s ? nf.format(s.tiers.HOT) : "–", s ? `${pct(s.tiers.HOT, enquiries)} of enquiries` : ""],
    ["Junk removed", s ? nf.format(s.tiers.JUNK) : "–", s ? "before any call" : ""],
    ["Site visits booked", s ? nf.format(s.visits?.booked ?? s.visitsBooked) : "–", s ? `${nf.format(s.optedOut)} opted out` : ""],
    ["Median time to call", median != null ? `${median} min` : "–", s ? `${nf.format(s.escalations.pending)} waiting · ${nf.format(s.escalations.escalated)} with backup` : ""],
    [
      "Speed to lead",
      s ? durationText(s.speedToLead.medianSeconds) : "–",
      s ? (s.speedToLead.count ? `median first reply · ${nf.format(s.speedToLead.count)} leads` : "no first replies yet") : "",
    ],
  ];

  const vf = s?.visits;
  const visitSteps: [string, number, string][] = vf
    ? [
        ["Visits booked", vf.booked, ""],
        ["Buyer arrived", vf.attended, "tapped \"Pahunch gaya\""],
        ["Liked it", vf.feedback.good, `${nf.format(vf.feedback.ok)} okay · ${nf.format(vf.feedback.bad)} didn't like it`],
      ]
    : [];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ScopeToggle scope={scope} onChange={setScope} />
        <p className="dash-note" aria-live="polite">
          {stats.error ? <span className="dash-err">{stats.error}</span> : s ? `Updated ${new Date(s.updatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}` : "Loading…"}
        </p>
      </div>

      {s?.riya && s.riya.failedReplies > 0 ? (
        <div role="alert" className="dash-c dash-alert">
          <p className="font-medium">
            Riya is failing: {nf.format(s.riya.failedReplies)} buyer{s.riya.failedReplies === 1 ? "" : "s"} got Kipps&apos; &quot;technical error&quot; reply in the
            last 30 minutes
            {s.riya.lastErrorAt ? `, last at ${new Date(s.riya.lastErrorAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}` : ""}.
          </p>
          <p className="mt-1 text-[13px]">
            Check the WhatsApp agent in Kipps: its LLM key and quota (AI → Model → API key). Those buyers need a reply by hand.
          </p>
        </div>
      ) : null}

      <section className="dash-c dash-kpis dash-in" aria-label="Key numbers">
        {kpis.map(([label, value, note]) => (
          <div key={label} className="dash-kpi">
            <p className="dash-label">{label}</p>
            <b>{value}</b>
            <span>{note || " "}</span>
          </div>
        ))}
      </section>

      <div className="dash-grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="dash-c" aria-labelledby="calls-t">
          <div className="dash-c-h">
            <h2 id="calls-t" className="dash-h2">
              Needs a call now
            </h2>
            <Link href="/dashboard/queue">Open call queue →</Link>
          </div>
          {calls.length === 0 ? (
            <p className="dash-empty">{esc.error ? <span className="dash-err">{esc.error}</span> : esc.data ? "Nobody is waiting. Every Hot lead has had a call." : "Loading…"}</p>
          ) : (
            <div className="dash-scroll">
              <table className="dash-tb min-w-[560px]">
                <thead>
                  <tr>
                    <th>Buyer</th>
                    <th>Why Hot</th>
                    <th className="r">Score</th>
                    <th>Rep</th>
                    <th>Time left</th>
                  </tr>
                </thead>
                <tbody>
                  {calls.slice(0, 6).map((c) => {
                    const t = timeLeft(c.createdAt, c.dueAt, now ?? Date.parse(c.createdAt));
                    const late = t.late || c.status === "ESCALATED";
                    return (
                      <tr key={c.id} className={late ? "flag" : undefined}>
                        <td className="nw">
                          <Link href={`/dashboard/leads/${c.lead.id}`} className="row-link">
                            {c.lead.firstName ?? "No name"}
                          </Link>
                        </td>
                        <td className="soft max-w-[28ch] truncate">{c.lead.whyHot ?? ""}</td>
                        <td className="r">{c.lead.leadScore ?? "–"}</td>
                        <td className="nw">
                          {c.rep.name}
                          {c.rep.isBackup ? <span className="soft"> · backup</span> : null}
                        </td>
                        <td className="w-[130px]">
                          <span className={`text-[12.5px] ${late ? "dash-err" : "soft"}`}>{c.status === "ESCALATED" ? "With backup" : t.text}</span>
                          <span className={`dash-bar mt-1 ${late ? "late" : ""}`} aria-hidden>
                            <i style={{ width: `${t.pct}%` }} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="dash-c" aria-labelledby="funnel-t">
          <div className="dash-c-h">
            <h2 id="funnel-t" className="dash-h2">
              Funnel
            </h2>
            <span className="dash-note">Enquiries in → buyers for the rep</span>
          </div>
          <ol className="dash-c-b grid gap-3" aria-label="Funnel">
            {(s?.funnel ?? []).map((step, i) => (
              <li key={step.key}>
                <div className="flex justify-between gap-4 text-[13px]">
                  <span className={i === last ? "font-medium" : "text-soft"}>{step.label}</span>
                  <span className="num">
                    {nf.format(step.value)}
                    <span className="ml-2 text-faint">{pct(step.value, enquiries)}</span>
                  </span>
                </div>
                <span className={`dash-bar mt-1.5 ${i === last ? "" : "dim"}`} aria-hidden>
                  <i style={{ width: `${Math.max(step.value > 0 ? 1.5 : 0, (step.value / top) * 100)}%` }} />
                </span>
              </li>
            ))}
            {!s ? <li className="text-faint">Loading…</li> : null}
          </ol>
        </section>
      </div>

      <section className="dash-c" aria-labelledby="visit-t">
        <div className="dash-c-h">
          <h2 id="visit-t" className="dash-h2">
            Visit funnel
          </h2>
          <span className="dash-note">
            {vf ? `${nf.format(vf.noShow)} no-show${vf.noShow === 1 ? "" : "s"} · arrival from the buyer's own tap, no QR` : "Booked → arrived → feedback"}
          </span>
        </div>
        <ol className="dash-c-b grid gap-3 sm:grid-cols-3" aria-label="Visit funnel">
          {visitSteps.map(([label, value, note], i) => (
            <li key={label}>
              <div className="flex justify-between gap-4 text-[13px]">
                <span className={i === visitSteps.length - 1 ? "font-medium" : "text-soft"}>{label}</span>
                <span className="num">
                  {nf.format(value)}
                  {i > 0 ? <span className="ml-2 text-faint">{pct(value, vf?.booked ?? 0)}</span> : null}
                </span>
              </div>
              <span className={`dash-bar mt-1.5 ${i === visitSteps.length - 1 ? "" : "dim"}`} aria-hidden>
                <i style={{ width: `${Math.max(value > 0 ? 1.5 : 0, (value / Math.max(1, vf?.booked ?? 0)) * 100)}%` }} />
              </span>
              {note ? <p className="mt-1 text-[12px] text-faint">{note}</p> : null}
            </li>
          ))}
          {!s ? <li className="text-faint">Loading…</li> : null}
        </ol>
      </section>

      <div className="dash-grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="dash-c" aria-labelledby="src-t">
          <div className="dash-c-h">
            <h2 id="src-t" className="dash-h2">
              Sources
            </h2>
            <span className="dash-note">By first source. Flagged: {Math.round(JUNK_FLAG * 100)}% junk or more</span>
          </div>
          {s && s.junkBySource.length === 0 ? (
            <p className="dash-empty">No leads yet.</p>
          ) : (
            <div className="dash-scroll">
              <table className="dash-tb min-w-[460px]">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th className="r">Leads</th>
                    <th className="r">Hot</th>
                    <th className="r">Junk</th>
                    <th className="r">Junk %</th>
                  </tr>
                </thead>
                <tbody>
                  {(s?.junkBySource ?? []).map((r) => {
                    const share = r.total ? r.junk / r.total : 0;
                    const flag = share >= JUNK_FLAG;
                    return (
                      <tr key={r.source} className={flag ? "flag" : undefined}>
                        <td>
                          <Link href={`/dashboard/leads?source=${encodeURIComponent(r.source)}`} className="row-link">
                            {r.source}
                          </Link>
                        </td>
                        <td className="r">{nf.format(r.total)}</td>
                        <td className="r">{nf.format(r.hot)}</td>
                        <td className="r">{nf.format(r.junk)}</td>
                        <td className={`r ${flag ? "dash-err" : ""}`}>{Math.round(share * 100)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="dash-c" aria-labelledby="junk-t">
          <div className="dash-c-h">
            <h2 id="junk-t" className="dash-h2">
              Why it was junk
            </h2>
            <span className="dash-note">Number check or the WhatsApp agent</span>
          </div>
          {s && s.junkByReason.length === 0 ? (
            <p className="dash-empty">No junk yet.</p>
          ) : (
            <ul className="dash-c-b grid gap-3">
              {(s?.junkByReason ?? []).map((r) => {
                const max = Math.max(1, ...(s?.junkByReason ?? []).map((x) => x.count));
                return (
                  <li key={r.reason}>
                    <div className="flex justify-between gap-4 text-[13px]">
                      <span>{JUNK_TEXT[r.reason] ?? r.reason}</span>
                      <span className="num">{nf.format(r.count)}</span>
                    </div>
                    <span className="dash-bar late mt-1.5" aria-hidden>
                      <i style={{ width: `${(r.count / max) * 100}%` }} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
