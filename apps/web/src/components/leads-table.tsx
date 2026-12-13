"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { type FunnelStats, type LeadRow, STAGE_LABEL, type Scope, TIER_LABEL, formatPhone } from "@/lib/api";
import { ago, nf, usePoll } from "@/lib/use-poll";
import { JUNK_TEXT, TierBadge } from "./lead-labels";
import { ScopeToggle } from "./overview-board";

const TIERS = ["HOT", "WARM", "COLD", "UNKNOWN", "JUNK"] as const;
const PAGE = 50;
const MAX = 200; // the API's cap per request

/** Every lead, newest first, with tier filters and search. Polls, so new leads appear on their own. */
export function LeadsTable() {
  const [scope, setScope] = useState<Scope>("all");
  const [tier, setTier] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    const id = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(id);
  }, [typed]);

  const stats = usePoll<FunnelStats>(`/api/admin/stats?scope=${scope}`, 5000);
  const query = new URLSearchParams({ limit: String(limit) });
  if (scope !== "all") query.set("simulated", String(scope === "simulated"));
  if (tier) query.set("tier", tier);
  if (q) query.set("q", q);
  const leads = usePoll<{ leads: LeadRow[]; nextCursor: string | null }>(`/api/admin/leads?${query}`, 5000);

  const s = stats.data;
  const total = s ? s.funnel.find((f) => f.key === "unique")?.value : undefined;
  const rows = leads.data?.leads;

  const chip = (value: string, label: string) => (
    <button
      key={value || "all"}
      type="button"
      role="radio"
      aria-checked={tier === value}
      onClick={() => {
        setTier(value);
        setLimit(PAGE);
      }}
      className={`rounded-full border px-3.5 py-1.5 text-sm ${
        tier === value ? "border-ink bg-ink text-paper" : value === "JUNK" ? "border-stop/45 text-stop hover:border-stop" : "border-line text-soft hover:border-ink hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex h-10 w-full max-w-xs items-center gap-2.5 rounded-full border border-line bg-white/[0.04] px-4 text-sm text-soft">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" />
          </svg>
          <span className="sr-only">Search leads</span>
          <input
            type="search"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setLimit(PAGE);
            }}
            placeholder="Name, number or project"
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint"
          />
        </label>
        <div role="radiogroup" aria-label="Tier" className="flex flex-wrap gap-2">
          {chip("", `All${total != null ? ` ${nf.format(total)}` : ""}`)}
          {TIERS.map((t) => chip(t, `${TIER_LABEL[t]}${s ? ` ${nf.format(s.tiers[t])}` : ""}`))}
        </div>
        <div className="ml-auto">
          <ScopeToggle
            scope={scope}
            onChange={(v) => {
              setScope(v);
              setLimit(PAGE);
            }}
          />
        </div>
      </div>

      <div className="dash-panel !p-0 overflow-hidden">
        {leads.error && !rows ? (
          <p className="p-6 text-stop">{leads.error}</p>
        ) : !rows ? (
          <p className="p-6 text-faint">Loading leads…</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-soft">{q || tier ? "No leads match. Try another filter." : "No leads yet. Upload a list, add one from the intake form, or run the 500-lead simulation."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-[15px]">
              <thead className="text-xs uppercase tracking-[0.08em] text-soft">
                <tr className="border-b border-line">
                  <th className="px-5 py-3.5 font-normal">Buyer</th>
                  <th className="py-3.5 pr-4 font-normal">Wants</th>
                  <th className="py-3.5 pr-4 font-normal">Source</th>
                  <th className="py-3.5 pr-4 font-normal">Tier</th>
                  <th className="py-3.5 pr-4 text-right font-normal">Score</th>
                  <th className="py-3.5 pr-4 font-normal">Stage</th>
                  <th className="py-3.5 pr-4 font-normal">Why</th>
                  <th className="py-3.5 pr-5 font-normal">Came in</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((lead) => (
                  <tr key={lead.id} className="border-b border-line align-top hover:bg-chip">
                    <td className="px-5 py-3">
                      <Link href={`/dashboard/leads/${lead.id}`} className="font-medium underline-offset-4 hover:underline">
                        {lead.firstName ?? <span className="text-faint">No name</span>}
                      </Link>
                      {lead.isSimulated ? <span className="ml-2 text-xs text-faint">sim</span> : null}
                      <span className="block font-mono text-[13px] text-soft">{formatPhone(lead.phone)}</span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">{[lead.bhk && `${lead.bhk} BHK`, lead.budget].filter(Boolean).join(" · ") || <span className="text-faint">–</span>}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {lead.sources[0] ?? "–"}
                      {lead.enquiryCount > 1 ? <span className="text-soft"> +{lead.enquiryCount - 1}</span> : null}
                    </td>
                    <td className="py-3 pr-4">
                      <TierBadge tier={lead.tier} />
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">{lead.leadScore ?? "–"}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">{STAGE_LABEL[lead.stage] ?? lead.stage}</td>
                    <td className="max-w-[36ch] py-3 pr-4 text-sm text-soft">
                      {lead.tier === "JUNK" && lead.junkReason && JUNK_TEXT[lead.junkReason] ? JUNK_TEXT[lead.junkReason] : (lead.whyHot ?? lead.junkReason ?? "")}
                    </td>
                    <td className="py-3 pr-5 whitespace-nowrap text-sm text-soft">{ago(lead.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows && rows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm text-soft">
            <span>
              Showing {nf.format(rows.length)}
              {!q && !tier && total != null ? ` of ${nf.format(total)}` : ""}
            </span>
            {leads.data?.nextCursor ? (
              limit < MAX ? (
                <button type="button" className="dash-btn dash-btn-sm" onClick={() => setLimit((n) => Math.min(MAX, n + PAGE))}>
                  Show {PAGE} more
                </button>
              ) : (
                <span>Search or filter to find older leads.</span>
              )
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
