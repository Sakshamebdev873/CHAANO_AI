import { bhkLabel } from "@chhaano/shared";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JUNK_TEXT, TierBadge } from "@/components/lead-labels";
import { MarkCalledButton } from "@/components/mark-called-button";
import { RepCoach } from "@/components/rep-coach";
import { STAGE_LABEL, durationText, formatPhone } from "@/lib/api";
import { CONSENT_TEXT, EVENT_TEXT, FEEDBACK_TEXT, eventDetail, type LeadDetail, lastCoach, openQuestions, when } from "@/lib/lead-detail";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Lead | Chhaano" };

export default function LeadPage({ params }: PageProps<"/dashboard/leads/[id]">) {
  return (
    <main className="dash-page">
      <Suspense fallback={<p className="text-faint">Loading lead…</p>}>
        <LeadView params={params} />
      </Suspense>
    </main>
  );
}

async function LeadView({ params }: { params: PageProps<"/dashboard/leads/[id]">["params"] }) {
  await requireSession();
  const { id } = await params;

  let lead: LeadDetail;
  try {
    ({ lead } = await serverApi<{ lead: LeadDetail }>(`/api/leads/${encodeURIComponent(id)}`));
  } catch {
    notFound();
  }

  // Newest first from the API: the latest scoring, and the escalation that is still open.
  const scored = lead.qualifications.find((q) => (q.fields.signals?.length ?? 0) > 0);
  const signals = scored?.fields.signals ?? [];
  const kippsQ = lead.qualifications.find((q) => q.source === "KIPPS_AGENT");
  const open = lead.escalations.find((e) => e.status === "PENDING" || e.status === "ESCALATED");
  const isJunk = lead.tier === "JUNK" || lead.stage === "JUNK";
  const junkText = lead.junkReason ? (JUNK_TEXT[lead.junkReason] ?? lead.junkReason) : null;
  const why = isJunk ? (junkText ?? lead.whyHot) : (lead.whyHot ?? junkText);
  const questions = openQuestions(lead.events);
  const coach = lastCoach(lead.events);
  const canCall = !isJunk && lead.stage !== "OPTOUT";
  const inr = (n: number) => (n >= 1e7 ? `₹${Math.round(n / 1e6) / 10}Cr` : n >= 1e5 ? `₹${Math.round(n / 1e4) / 10}L` : `₹${Math.round(n / 1e3)}k`);
  const noShow = lead.events.some((e) => e.type === "visit.no_show");
  const visitStatus = lead.visitAttendedAt
    ? `Arrived ${when.format(new Date(lead.visitAttendedAt))}${lead.visitFeedback ? ` · ${FEEDBACK_TEXT[lead.visitFeedback] ?? lead.visitFeedback}` : ""}`
    : noShow
      ? "No-show"
      : lead.visitSlotText
        ? "Booked"
        : null;
  const loanCheck = lead.affordability
    ? `${lead.affordability === "yes" ? "Fits" : lead.affordability === "stretch" ? "Stretch" : "Short"}${lead.downPaymentGapInr ? ` · down payment short ${inr(lead.downPaymentGapInr)}` : ""}${lead.monthlyIncome ? ` · income ${inr(lead.monthlyIncome)}/mo` : ""}`
    : null;
  const firstReply = lead.firstContactAt ? durationText((Date.parse(lead.firstContactAt) - Date.parse(lead.createdAt)) / 1000) : null;

  // Only rows that have a value: an empty field is left out, not shown as "–".
  const details = (
    [
      ["Wants", [lead.bhk && bhkLabel(lead.bhk), lead.location].filter(Boolean).join(" · ") || null],
      ["Budget", lead.budget],
      ["Project", lead.project],
      ["Buying in", lead.timelineMonths != null ? (lead.timelineMonths <= 1 ? "This month" : `${lead.timelineMonths} months`) : null],
      ["Loan", lead.loanStatus],
      ["Purpose", lead.purpose],
      ["Decides", lead.decisionMaker],
      ["Site visit", lead.visitSlotText],
      ["Visit", visitStatus],
      ["Objection", lead.objection],
      ["Loan check", loanCheck],
      ["Updates", lead.followUpOptIn == null ? null : lead.followUpOptIn ? "Opted in" : "Said no"],
      ["Sources", lead.sources.length ? `${lead.sources.join(", ")}${lead.enquiryCount > 1 ? ` · ${lead.enquiryCount} enquiries` : ""}` : null],
      ["Consent", lead.consentSource],
      ["Came in", when.format(new Date(lead.createdAt))],
      ["First reply in", firstReply],
    ] as [string, string | null][]
  ).filter((row): row is [string, string] => Boolean(row[1]));

  return (
    <div className="dash-grid lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="dash-c dash-in lg:sticky lg:top-[76px]" aria-label="Lead">
        <div className="dash-c-b grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <TierBadge tier={lead.tier} />
            <span className="dash-t">{STAGE_LABEL[lead.stage] ?? lead.stage}</span>
            {lead.isSimulated ? <span className="font-mono text-[11px] text-faint">SIMULATED</span> : null}
          </div>
          <div>
            <h1 className="dash-h1">{lead.firstName ?? "No name"}</h1>
            <a href={`tel:${lead.phone}`} className="mt-1 block font-mono text-[13px] text-soft hover:text-ink">
              {formatPhone(lead.phone)}
            </a>
          </div>
          <div className="flex items-end justify-between gap-4 border-y border-line py-3">
            <div>
              <p className="dash-label">Score</p>
              <p className="mt-1 text-[34px] font-medium leading-none tracking-tight num">
                {lead.leadScore ?? "–"}
                <span className="text-base text-faint">/100</span>
              </p>
            </div>
            {open ? (
              <div className="text-right">
                <p className="dash-label">Rep</p>
                <p className="mt-1 font-medium">
                  {open.rep.name}
                  {open.rep.isBackup ? <span className="font-normal text-soft"> · backup</span> : null}
                </p>
                <p className={`text-[12.5px] ${open.status === "ESCALATED" ? "dash-err" : "text-faint"}`}>
                  {open.status === "ESCALATED" ? "Missed: with backup" : `Due ${when.format(new Date(open.dueAt))}`}
                </p>
              </div>
            ) : null}
          </div>
          <div className="grid gap-2">
            <a href={`tel:${lead.phone}`} className="dash-btn dash-btn-pri">
              Call {lead.firstName ?? "buyer"}
            </a>
            {open ? <MarkCalledButton escalationId={open.id} /> : null}
            <Link href={`/dashboard/leads/${encodeURIComponent(lead.id)}/proof`} className="dash-btn">
              Proof pack (CP Shield)
            </Link>
          </div>
          <dl className="dash-dl text-[13px]">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {why ? (
          <section className="dash-c dash-in" aria-labelledby="why-t">
            <div className="dash-c-h">
              <h2 id="why-t" className="dash-h2">
                {isJunk ? "Why it's junk" : lead.tier === "HOT" ? "Why Hot" : "Why"}
              </h2>
            </div>
            <div className="dash-c-b">
              <p className={`dash-quote text-[14.5px] ${isJunk ? "junk" : ""}`}>{why}</p>
            </div>
          </section>
        ) : null}

        {canCall ? <RepCoach leadId={lead.id} last={coach?.coach ?? null} lastAt={coach ? when.format(new Date(coach.at)) : null} /> : null}

        {questions.length ? (
          <section className="dash-c dash-in" aria-labelledby="oq-t">
            <div className="dash-c-h">
              <h2 id="oq-t" className="dash-h2">
                Open questions
              </h2>
              <span className="dash-note">Not in the knowledge base: answer these on the call</span>
            </div>
            <div className="dash-scroll">
              <table className="dash-tb">
                <tbody>
                  {questions.map((q) => (
                    <tr key={q.id}>
                      <td>{q.question}</td>
                      <td className="nw r w-[170px] font-mono text-[12px] text-faint">{when.format(new Date(q.at))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {lead.consents?.length ? (
          <section className="dash-c dash-in" aria-labelledby="consent-t">
            <div className="dash-c-h">
              <h2 id="consent-t" className="dash-h2">
                Consent log
              </h2>
              <span className="dash-note">Every opt-in, opt-out and call request, with its source</span>
            </div>
            <div className="dash-scroll">
              <table className="dash-tb">
                <tbody>
                  {lead.consents.map((c) => (
                    <tr key={c.id}>
                      <td className="nw w-[170px] font-mono text-[12px] text-faint">{when.format(new Date(c.at))}</td>
                      <td>{CONSENT_TEXT[c.kind] ?? c.kind}</td>
                      <td className="soft">{c.source.replace(/_/g, " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {signals.length ? (
          <section className="dash-c dash-in" aria-labelledby="score-t">
            <div className="dash-c-h">
              <h2 id="score-t" className="dash-h2">
                How the score adds up
              </h2>
              {kippsQ?.tier || kippsQ?.score != null ? (
                <span className="dash-note">
                  Kipps said {kippsQ.tier ?? ""}
                  {kippsQ.score != null ? ` (${kippsQ.score})` : ""}; our rubric decides the tier
                </span>
              ) : null}
            </div>
            <div className="dash-scroll">
              <table className="dash-tb min-w-[560px]">
                <thead>
                  <tr>
                    <th>Signal</th>
                    <th>What the buyer said</th>
                    <th className="r">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {signals.map((sig) => (
                    <tr key={sig.key}>
                      <td className="nw">{sig.label}</td>
                      <td className="soft">{sig.why}</td>
                      <td className="r w-[150px]">
                        <span className="flex items-center justify-end gap-2.5">
                          <span className="dash-bar w-14" aria-hidden>
                            <i style={{ width: `${sig.max ? (sig.points / sig.max) * 100 : 0}%` }} />
                          </span>
                          <span className="w-12">
                            {sig.points}
                            <span className="text-faint">/{sig.max}</span>
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {kippsQ?.summary ? (
          <section className="dash-c dash-in" aria-labelledby="heard-t">
            <div className="dash-c-h">
              <h2 id="heard-t" className="dash-h2">
                What the WhatsApp agent heard
              </h2>
            </div>
            <p className="dash-c-b leading-relaxed">{kippsQ.summary}</p>
          </section>
        ) : null}

        <section className="dash-c dash-in" aria-labelledby="act-t">
          <div className="dash-c-h">
            <h2 id="act-t" className="dash-h2">
              Activity
            </h2>
            <span className="dash-note">Every step the agent and the reps took</span>
          </div>
          {lead.events.length === 0 ? (
            <p className="dash-empty">Nothing logged yet.</p>
          ) : (
            <div className="dash-scroll">
              <table className="dash-tb">
                <tbody>
                  {[...lead.events].reverse().map((e) => {
                    const detail = eventDetail(e);
                    return (
                      <tr key={e.id}>
                        <td className="nw w-[170px] font-mono text-[12px] text-faint">{when.format(new Date(e.createdAt))}</td>
                        <td>
                          {EVENT_TEXT[e.type] ?? e.type}
                          {detail ? <span className="soft"> · {detail}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
