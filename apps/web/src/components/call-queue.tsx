"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { type EscalationRow, type LeadRow, STAGE_LABEL, formatPhone } from "@/lib/api";
import type { LeadDetail } from "@/lib/lead-detail";
import { dueText, usePoll } from "@/lib/use-poll";
import { TierBadge } from "./lead-labels";
import { MarkCalledButton } from "./mark-called-button";

type Tab = "hot" | "warm";

/** Rep's working screen: who to call first on the left, that buyer in the middle, the actions on the right. */
export function CallQueue() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>("hot");

  const esc = usePoll<{ escalations: EscalationRow[] }>("/api/admin/escalations", 5000);
  const warm = usePoll<{ leads: LeadRow[] }>(tab === "warm" ? "/api/admin/leads?tier=WARM&limit=30" : null, 10_000);

  const hotList = esc.data?.escalations ?? [];
  const warmList = warm.data?.leads ?? [];
  const firstId = tab === "hot" ? hotList[0]?.lead.id : warmList[0]?.id;
  const selectedId = params.get("lead") ?? firstId ?? null;
  const detail = usePoll<{ lead: LeadDetail }>(selectedId ? `/api/admin/leads/${encodeURIComponent(selectedId)}` : null, 10_000);
  const lead = detail.data?.lead.id === selectedId ? detail.data.lead : null;
  const openEsc = hotList.find((e) => e.lead.id === selectedId);

  const select = (id: string) => router.replace(`${pathname}?lead=${encodeURIComponent(id)}`, { scroll: false });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_270px]">
      <section aria-label="Queue" className="dash-panel !p-2.5">
        <div role="tablist" aria-label="Which leads" className="flex gap-1.5 p-1.5 pb-2.5 text-sm">
          {(
            [
              ["hot", `Hot ${esc.data ? hotList.length : ""}`],
              ["warm", "Warm"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`rounded-full px-3.5 py-1.5 ${tab === value ? "bg-ink text-paper" : "border border-line text-soft hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "hot" ? (
          hotList.length === 0 ? (
            <p className="px-3 py-4 text-sm text-soft">{esc.data ? "Nobody is waiting on a call. New Hot leads show up here within seconds." : "Loading…"}</p>
          ) : (
            <ul className="space-y-1">
              {hotList.map((e) => {
                const due = dueText(e.dueAt);
                const on = e.lead.id === selectedId;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => select(e.lead.id)}
                      aria-current={on ? "true" : undefined}
                      className={`block w-full rounded-2xl px-3 py-3 text-left transition-colors ${on ? "bg-white/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]" : "hover:bg-chip"}`}
                    >
                      <span className="flex justify-between gap-2">
                        <b className="font-medium">{e.lead.firstName ?? "No name"}</b>
                        <span className={`text-xs ${e.status === "ESCALATED" || due.late ? "text-stop" : "text-soft"}`}>{e.status === "ESCALATED" ? "with backup" : due.text}</span>
                      </span>
                      <span className="mt-0.5 block text-sm text-soft">
                        Score {e.lead.leadScore ?? "–"} · {e.rep.name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : warmList.length === 0 ? (
          <p className="px-3 py-4 text-sm text-soft">{warm.data ? "No warm leads right now." : "Loading…"}</p>
        ) : (
          <ul className="space-y-1">
            {warmList.map((l) => {
              const on = l.id === selectedId;
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => select(l.id)}
                    aria-current={on ? "true" : undefined}
                    className={`block w-full rounded-2xl px-3 py-3 text-left transition-colors ${on ? "bg-white/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]" : "hover:bg-chip"}`}
                  >
                    <span className="flex justify-between gap-2">
                      <b className="font-medium">{l.firstName ?? "No name"}</b>
                      <span className="text-xs text-soft">{l.leadScore ?? "–"}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-soft">{[l.bhk && `${l.bhk} BHK`, l.budget, l.location].filter(Boolean).join(" · ") || "No details yet"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Selected lead" className="dash-panel min-w-0">
        {!selectedId ? (
          <p className="text-soft">Pick a lead on the left.</p>
        ) : !lead ? (
          <p className="text-faint">{detail.error ?? "Loading lead…"}</p>
        ) : (
          <LeadSummary lead={lead} />
        )}
      </section>

      <aside aria-label="Actions" className="dash-panel flex flex-col gap-3 lg:col-span-2 xl:col-span-1">
        {lead ? (
          <>
            {openEsc ? (
              <p className={`text-sm ${dueText(openEsc.dueAt).late ? "text-stop" : "text-soft"}`}>
                {openEsc.status === "ESCALATED" ? "Sent to the backup rep" : dueText(openEsc.dueAt).text}
              </p>
            ) : null}
            <a href={`tel:${lead.phone}`} className="dash-btn dash-btn-pri !min-h-12 text-[15px]">
              Call {lead.firstName ?? "buyer"}
            </a>
            {openEsc ? <MarkCalledButton escalationId={openEsc.id} onDone={esc.reload} /> : null}
            <Link href={`/dashboard/leads/${lead.id}`} className="dash-btn">
              Open lead page
            </Link>
            {openEsc ? (
              <p className="mt-2 text-sm text-soft">
                With <span className="text-ink">{openEsc.rep.name}</span>
                {openEsc.rep.isBackup ? " (backup)" : ""}. If nobody confirms the call in time, it goes to the backup rep.
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-soft">Actions show up when you pick a lead.</p>
        )}
      </aside>
    </div>
  );
}

function LeadSummary({ lead }: { lead: LeadDetail }) {
  const rubric = lead.qualifications.find((q) => q.source === "RUBRIC");
  const kippsQ = lead.qualifications.find((q) => q.source === "KIPPS_AGENT");
  const signals = (rubric?.fields.signals ?? []).filter((s) => s.max > 0).sort((a, b) => b.max - a.max).slice(0, 6);
  const facts: [string, string | null][] = [
    ["Wants", [lead.bhk && `${lead.bhk} BHK`, lead.location].filter(Boolean).join(", ") || null],
    ["Budget", lead.budget],
    ["Buying in", lead.timelineMonths != null ? `${lead.timelineMonths} months` : null],
    ["Loan", lead.loanStatus],
    ["Site visit", lead.visitSlotText],
    ["Stage", STAGE_LABEL[lead.stage] ?? lead.stage],
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="dash-kicker">{[lead.sources.join(", "), lead.project].filter(Boolean).join(" · ") || "Lead"}</p>
          <h2 className="mt-2.5 font-display text-4xl leading-none tracking-tight">{lead.firstName ?? "No name"}</h2>
          <p className="mt-2 font-mono text-sm text-soft">
            {formatPhone(lead.phone)}
            {lead.enquiryCount > 1 ? <span className="font-sans"> · {lead.enquiryCount} enquiries merged</span> : null}
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-5xl leading-none tabular-nums">{lead.leadScore ?? "–"}</p>
          <div className="mt-2">
            <TierBadge tier={lead.tier} />
          </div>
        </div>
      </div>

      {lead.whyHot ? <p className="border-l-2 border-ink pl-4 leading-relaxed">{lead.whyHot}</p> : null}

      {signals.length ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {signals.map((s) => (
            <div key={s.key} className="rounded-2xl border border-line px-3 py-2.5 text-sm">
              <p className="text-soft">{s.label}</p>
              <p className="mt-1 text-lg tabular-nums">
                {s.points}
                <span className="text-faint">/{s.max}</span>
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-soft">Not scored yet. The score comes once the WhatsApp agent saves the buyer&apos;s answers.</p>
      )}

      {kippsQ?.summary ? (
        <div className="rounded-2xl border border-line bg-black/30 px-4 py-3">
          <p className="text-xs uppercase tracking-[0.12em] text-soft">What the WhatsApp agent heard</p>
          <p className="mt-1.5 leading-relaxed">{kippsQ.summary}</p>
        </div>
      ) : null}

      <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-t border-line py-2">
            <dt className="text-soft">{k}</dt>
            <dd className="text-right">{v ?? <span className="text-faint">–</span>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
