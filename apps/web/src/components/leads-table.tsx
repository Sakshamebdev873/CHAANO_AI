"use client";

import { bhkLabel } from "@chhaano/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { type FunnelStats, type LeadsPage, STAGE_LABEL, type Scope, TIER_LABEL, formatPhone } from "@/lib/api";
import { pagerCanPrev, pagerCursor, pagerNext, pagerPrev, pagerRange, pagerStart, type PagerState } from "@/lib/pager";
import { ago, nf, usePoll } from "@/lib/use-poll";
import { TierBadge, whyText } from "./lead-labels";

const TIERS = ["HOT", "WARM", "COLD", "UNKNOWN", "JUNK"] as const;
const PAGE = 25;

/** Every lead, newest first (B): tier chips, source and real/simulated filters, CSV export, Previous/Next. */
export function LeadsTable() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const [tier, setTier] = useState("");
  const [source, setSource] = useState(() => params.get("source") ?? "");
  const [scope, setScope] = useState<Scope>("all");

  // Any filter change starts again at page 1: the pager belongs to one set of filters.
  const filters = new URLSearchParams();
  if (tier) filters.set("tier", tier);
  if (source) filters.set("source", source);
  if (scope !== "all") filters.set("simulated", String(scope === "simulated"));
  if (q) filters.set("q", q);
  const key = filters.toString();
  const [pg, setPg] = useState<{ key: string; s: PagerState }>({ key, s: pagerStart() });
  const pager = pg.key === key ? pg.s : pagerStart();

  const list = new URLSearchParams(filters);
  list.set("limit", String(PAGE));
  const cursor = pagerCursor(pager);
  if (cursor) list.set("cursor", cursor);

  const stats = usePoll<FunnelStats>(`/api/admin/stats?scope=${scope}`, 5000);
  const leads = usePoll<LeadsPage>(`/api/admin/leads?${list}`, 5000);
  const s = stats.data;
  const rows = leads.data?.leads;
  const total = leads.data?.total ?? 0;
  const unique = s?.funnel.find((f) => f.key === "unique")?.value;

  const clearSearch = () => {
    const next = new URLSearchParams(params);
    next.delete("q");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const chip = (value: string, label: string, count: number | undefined) => (
    <button
      key={value || "all"}
      type="button"
      role="radio"
      aria-checked={tier === value}
      onClick={() => setTier(value)}
      className={`dash-chip ${value === "JUNK" ? "dash-chip-junk" : ""}`}
    >
      {label}
      {count != null ? <b>{nf.format(count)}</b> : null}
    </button>
  );

  return (
    <section className="dash-c dash-in" aria-label="Leads">
      <div className="dash-c-h">
        <div role="radiogroup" aria-label="Tier" className="dash-chips">
          {chip("", "All", unique)}
          {TIERS.map((t) => chip(t, TIER_LABEL[t] ?? t, s?.tiers[t]))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="lead-source">
            Source
          </label>
          <select id="lead-source" className="dash-select" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {(s?.junkBySource ?? []).map((r) => (
              <option key={r.source} value={r.source}>
                {r.source}
              </option>
            ))}
            {source && s && !s.junkBySource.some((r) => r.source === source) ? <option value={source}>{source}</option> : null}
          </select>
          <label className="sr-only" htmlFor="lead-scope">
            Real or simulated
          </label>
          <select id="lead-scope" className="dash-select" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            <option value="all">Real and simulated</option>
            <option value="real">Real only</option>
            <option value="simulated">Simulated only</option>
          </select>
          <a href={`/api/admin/leads/export${key ? `?${key}` : ""}`} className="dash-btn" download>
            Export CSV
          </a>
        </div>
      </div>

      {q ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] text-soft">
          Search: <b className="font-medium text-ink">{q}</b>
          <button type="button" className="dash-btn dash-btn-sm" onClick={clearSearch}>
            Clear
          </button>
        </div>
      ) : null}

      {leads.error && !rows ? (
        <p className="dash-empty dash-err">{leads.error}</p>
      ) : !rows ? (
        <p className="dash-empty">Loading leads…</p>
      ) : rows.length === 0 ? (
        <p className="dash-empty">{key ? "No leads match. Try another filter." : "No leads yet. Upload a list, add one, or run the simulation."}</p>
      ) : (
        <div className="dash-scroll">
          <table className="dash-tb min-w-[1040px]">
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Wants</th>
                <th>Budget</th>
                <th>Source</th>
                <th>Tier</th>
                <th className="r">Score</th>
                <th>Stage</th>
                <th>Why</th>
                <th>Came in</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => (
                <tr key={lead.id}>
                  <td className="nw">
                    <Link href={`/dashboard/leads/${lead.id}`} className="row-link">
                      {lead.firstName ?? <span className="text-faint">No name</span>}
                    </Link>
                    {lead.isSimulated ? <span className="ml-1.5 font-mono text-[11px] text-faint">SIM</span> : null}
                    <span className="sub">{formatPhone(lead.phone)}</span>
                  </td>
                  <td className="nw">{[lead.bhk && bhkLabel(lead.bhk), lead.location].filter(Boolean).join(" · ")}</td>
                  <td className="nw">{lead.budget ?? ""}</td>
                  <td className="nw">
                    {lead.sources[0] ?? ""}
                    {lead.enquiryCount > 1 ? <span className="soft"> +{lead.enquiryCount - 1}</span> : null}
                  </td>
                  <td>
                    <TierBadge tier={lead.tier} />
                  </td>
                  <td className="r">{lead.leadScore ?? "–"}</td>
                  <td className="nw">{STAGE_LABEL[lead.stage] ?? lead.stage}</td>
                  <td className="soft max-w-[34ch]">{whyText(lead)}</td>
                  <td className="nw soft">{ago(lead.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
        <span className="dash-note num" aria-live="polite">
          {rows ? pagerRange(pager, PAGE, rows.length, total) : " "}
        </span>
        <span className="flex gap-2">
          <button type="button" className="dash-btn dash-btn-sm" disabled={!pagerCanPrev(pager)} onClick={() => setPg({ key, s: pagerPrev(pager) })}>
            Previous
          </button>
          <button
            type="button"
            className="dash-btn dash-btn-sm"
            disabled={!leads.data?.nextCursor}
            onClick={() => leads.data?.nextCursor && setPg({ key, s: pagerNext(pager, leads.data.nextCursor) })}
          >
            Next
          </button>
        </span>
      </div>
    </section>
  );
}
