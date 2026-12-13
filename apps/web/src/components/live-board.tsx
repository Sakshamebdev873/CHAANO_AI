"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { type FunnelStats, type LeadRow, STAGE_LABEL, type Scope, TIER_LABEL, apiFetch, formatPhone } from "@/lib/api";
import { JUNK_TEXT, TierBadge } from "./lead-labels";

const POLL_MS = 3000;
const TIERS = ["HOT", "WARM", "COLD", "UNKNOWN", "JUNK"] as const;
const SCOPES: [Scope, string][] = [
  ["all", "All leads"],
  ["real", "Real"],
  ["simulated", "Simulated 500"],
];

const nf = new Intl.NumberFormat("en-IN");

/** Poll a same-origin admin route every 3 sec while the tab is visible. */
function usePoll<T>(url: string): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const urlRef = useRef(url);

  const load = useCallback(async () => {
    const want = urlRef.current;
    try {
      const data = await apiFetch<T>(want, { cache: "no-store" }, "");
      if (urlRef.current === want) setState({ data, error: null });
    } catch (err) {
      setState((s) => ({ ...s, error: err instanceof Error ? err.message : "Can't load." }));
    }
  }, []);

  useEffect(() => {
    urlRef.current = url;
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [load, url]);

  return state;
}

export function LiveBoard() {
  const [scope, setScope] = useState<Scope>("all");
  const [tier, setTier] = useState<string>("");
  const stats = usePoll<FunnelStats>(`/api/admin/stats?scope=${scope}`);
  const leadsQuery = new URLSearchParams({ limit: "40" });
  if (scope !== "all") leadsQuery.set("simulated", String(scope === "simulated"));
  if (tier) leadsQuery.set("tier", tier);
  const leads = usePoll<{ leads: LeadRow[] }>(`/api/admin/leads?${leadsQuery}`);

  const s = stats.data;
  const enquiries = s?.funnel.find((f) => f.key === "enquiries")?.value ?? 0;
  const hot = s?.tiers.HOT ?? 0;
  const top = Math.max(1, enquiries);
  const last = (s?.funnel.length ?? 0) - 1;

  return (
    <section aria-label="Lead funnel">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="radiogroup" aria-label="Which leads" className="inline-flex rounded-full border border-line p-1 text-sm">
          {SCOPES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={scope === value}
              onClick={() => setScope(value)}
              className={`rounded-full px-4 py-1.5 transition-colors ${scope === value ? "bg-ink text-paper" : "text-soft hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-faint" aria-live="polite">
          {stats.error ? <span className="text-stop">{stats.error}</span> : s ? "Live · updates every 3 sec" : "Loading…"}
        </p>
      </div>

      {/* The number the demo is about. */}
      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <p className="text-sm uppercase tracking-[0.14em] text-soft">Enquiries in → buyers for the rep</p>
          <p className="mt-3 font-display text-7xl leading-none tabular-nums sm:text-8xl">
            {nf.format(enquiries)} <span className="text-faint">→</span> {nf.format(hot)}
          </p>
          <p className="mt-5 max-w-[46ch] leading-relaxed text-soft">
            {s
              ? `${nf.format(s.duplicatesMerged)} repeat enquiries merged, ${nf.format(s.tiers.JUNK)} junk removed before any call, ${nf.format(s.visitsBooked)} site visits booked.`
              : " "}
            {scope !== "real" && s && enquiries > 0 ? " Simulated leads are synthetic, scored with the same rubric." : ""}
          </p>
          <dl className="mt-8 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line text-center">
            {(
              [
                ["Waiting on rep", s?.escalations.pending],
                ["Sent to backup", s?.escalations.escalated],
                ["Median time to call", s?.escalations.medianAckMinutes != null ? `${s.escalations.medianAckMinutes} min` : undefined],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="bg-paper px-3 py-4">
                <dt className="text-xs text-soft">{label}</dt>
                <dd className="mt-1 font-display text-3xl tabular-nums">{value ?? "–"}</dd>
              </div>
            ))}
          </dl>
        </div>

        <ol className="space-y-3" aria-label="Funnel">
          {(s?.funnel ?? []).map((step, i) => (
            <li key={step.key}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className={i === last ? "font-medium" : "text-soft"}>{step.label}</span>
                <span className="font-mono tabular-nums">{nf.format(step.value)}</span>
              </div>
              <div className="mt-1.5 h-3 rounded-full bg-chip">
                <div
                  className={`h-3 rounded-full transition-[width] duration-700 ease-[var(--ease-out-soft)] ${i === last ? "bg-ink" : "bg-ink/35"}`}
                  style={{ width: `${Math.max(step.value > 0 ? 1.5 : 0, (step.value / top) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-14 grid gap-10 lg:grid-cols-2">
        <div>
          <h3 className="font-display text-3xl">Where junk comes from</h3>
          <p className="mt-2 text-sm text-soft">By first source. Marketing can stop paying for the worst ones.</p>
          <table className="mt-5 w-full border-collapse text-left text-[15px]">
            <thead className="text-sm text-soft">
              <tr className="border-b border-line">
                <th className="py-2 pr-4 font-medium">Source</th>
                <th className="py-2 pr-4 text-right font-medium">Leads</th>
                <th className="py-2 pr-4 text-right font-medium">Junk</th>
                <th className="py-2 text-right font-medium">Hot</th>
              </tr>
            </thead>
            <tbody>
              {(s?.junkBySource ?? []).map((r) => (
                <tr key={r.source} className="border-b border-line">
                  <td className="py-2 pr-4">{r.source}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">{nf.format(r.total)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {nf.format(r.junk)} <span className="text-faint">({r.total ? Math.round((r.junk / r.total) * 100) : 0}%)</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{nf.format(r.hot)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h3 className="font-display text-3xl">Why it was junk</h3>
          <p className="mt-2 text-sm text-soft">Caught by the number check before Kipps, or by the WhatsApp agent.</p>
          <ul className="mt-5 divide-y divide-line border-y border-line text-[15px]">
            {(s?.junkByReason ?? []).map((r) => (
              <li key={r.reason} className="flex justify-between py-2">
                <span>{JUNK_TEXT[r.reason] ?? r.reason}</span>
                <span className="tabular-nums">{nf.format(r.count)}</span>
              </li>
            ))}
            {s && s.junkByReason.length === 0 ? <li className="py-2 text-soft">No junk yet.</li> : null}
          </ul>
        </div>
      </div>

      <div className="mt-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h3 className="font-display text-3xl">Leads, live</h3>
          <div role="radiogroup" aria-label="Tier" className="flex flex-wrap gap-2 text-sm">
            {[["", "All"] as const, ...TIERS.map((t) => [t, `${TIER_LABEL[t]}${s ? ` ${nf.format(s.tiers[t])}` : ""}`] as const)].map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                role="radio"
                aria-checked={tier === value}
                onClick={() => setTier(value)}
                className={`rounded-full border px-3 py-1 ${tier === value ? "border-ink bg-ink text-paper" : "border-line text-soft hover:border-ink hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <LeadTable leads={leads.data?.leads} error={leads.error} />
      </div>
    </section>
  );
}

function LeadTable({ leads, error }: { leads: LeadRow[] | undefined; error: string | null }) {
  if (error && !leads) return <p className="mt-8 text-stop">{error}</p>;
  if (!leads) return <p className="mt-8 text-faint">Loading leads…</p>;
  if (leads.length === 0) {
    return <p className="mt-8 text-soft">No leads here yet. Upload a list, add one from the intake form, or run the 500-lead simulation.</p>;
  }
  return (
    <div className="mt-6 overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-left text-[15px]">
        <thead className="text-sm text-soft">
          <tr className="border-b border-line">
            <th className="py-3 pr-4 font-medium">Name</th>
            <th className="py-3 pr-4 font-medium">Mobile</th>
            <th className="py-3 pr-4 font-medium">Tier</th>
            <th className="py-3 pr-4 text-right font-medium">Score</th>
            <th className="py-3 pr-4 font-medium">Stage</th>
            <th className="py-3 font-medium">Why</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr key={lead.id} className="border-b border-line align-top hover:bg-chip">
              <td className="py-3 pr-4">
                <Link href={`/dashboard/leads/${lead.id}`} className="underline-offset-4 hover:underline">
                  {lead.firstName ?? <span className="text-faint">No name</span>}
                </Link>
                {lead.isSimulated ? <span className="ml-2 text-xs text-faint">sim</span> : null}
              </td>
              <td className="py-3 pr-4 font-mono whitespace-nowrap">{formatPhone(lead.phone)}</td>
              <td className="py-3 pr-4">
                <TierBadge tier={lead.tier} />
              </td>
              <td className="py-3 pr-4 text-right tabular-nums">{lead.leadScore ?? "–"}</td>
              <td className="py-3 pr-4 whitespace-nowrap">{STAGE_LABEL[lead.stage] ?? lead.stage}</td>
              <td className="max-w-[44ch] py-3 text-sm text-soft">{lead.tier === "JUNK" && lead.junkReason && JUNK_TEXT[lead.junkReason] ? JUNK_TEXT[lead.junkReason] : (lead.whyHot ?? lead.junkReason ?? "")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
