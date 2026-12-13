import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JUNK_TEXT, TierBadge } from "@/components/lead-labels";
import { STAGE_LABEL, formatPhone } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Lead | Chhaano" };

interface Signal {
  key: string;
  label: string;
  points: number;
  max: number;
  why: string;
}

interface LeadDetail {
  id: string;
  phone: string;
  firstName: string | null;
  project: string | null;
  location: string | null;
  budget: string | null;
  bhk: string | null;
  timelineMonths: number | null;
  loanStatus: string | null;
  purpose: string | null;
  decisionMaker: string | null;
  visitSlotText: string | null;
  stage: string;
  tier: string | null;
  leadScore: number | null;
  whyHot: string | null;
  junkReason: string | null;
  enquiryCount: number;
  sources: string[];
  consentSource: string | null;
  isSimulated: boolean;
  kippsSyncedAt: string | null;
  createdAt: string;
  qualifications: { id: string; source: string; score: number | null; tier: string | null; summary: string | null; fields: { signals?: Signal[] }; createdAt: string }[];
  escalations: { id: string; status: string; dueAt: string; ackedAt: string | null; rep: { name: string; isBackup: boolean } }[];
  events: { id: string; type: string; payload: Record<string, unknown>; createdAt: string }[];
}

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** What each audit event means, in a line. The timeline is the "agent trace" in the demo. */
const EVENT_TEXT: Record<string, string> = {
  "lead.created": "Lead created",
  "lead.merged": "Same number again: merged",
  "lead.junk": "Junk at intake",
  "kipps.upsert": "Saved to Kipps Contacts",
  "kipps.upsert.failed": "Kipps contact save failed",
  "kipps.workflow": "Sent into the Kipps Triage workflow",
  "kipps.workflow.failed": "Kipps workflow push failed",
  "kipps.skipped": "Not sent to Kipps",
  "qual.saved": "WhatsApp agent saved the answers",
  "escalation.opened": "Hot: card for the rep, timer started",
  "escalation.no_rep": "Hot, but no rep is set up",
  "escalation.acked": "Rep called the buyer",
  "escalation.timeout": "Rep did not confirm in time",
  "escalation.backup": "Sent to the backup rep",
  "card.logged": "Rep card ready (WhatsApp not connected yet)",
  "card.sent": "Rep card sent on WhatsApp",
  "card.failed": "Rep card failed to send",
  "call.started": "Voice call started",
  "call.failed": "Voice call failed",
};

function eventDetail(e: LeadDetail["events"][number]): string {
  const p = e.payload;
  if (e.type === "qual.saved") return `${p.tier} · score ${p.score}${p.kippsTier ? ` · Kipps said ${p.kippsTier}` : ""}`;
  if (e.type === "lead.merged") return `enquiry #${p.enquiryCount} from ${(p.sources as string[] | undefined)?.join(", ")}`;
  if (e.type === "kipps.skipped") return String(p.reason ?? "");
  if (e.type.startsWith("escalation.") && p.rep) return String(p.rep);
  if (e.type.endsWith(".failed") && p.message) return String(p.message);
  return "";
}

export default function LeadPage({ params }: PageProps<"/dashboard/leads/[id]">) {
  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
      <p className="pt-10 text-sm">
        <Link href="/dashboard" className="text-soft underline-offset-4 hover:text-ink hover:underline">
          ← Dashboard
        </Link>
      </p>
      <Suspense fallback={<p className="mt-10 text-faint">Loading lead…</p>}>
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

  const rubric = lead.qualifications.find((q) => q.source === "RUBRIC");
  const kippsQ = lead.qualifications.find((q) => q.source === "KIPPS_AGENT");
  const signals = rubric?.fields.signals ?? [];
  const facts: [string, string | number | null][] = [
    ["Project", lead.project],
    ["Locality", lead.location],
    ["Budget", lead.budget],
    ["BHK", lead.bhk],
    ["Buying in", lead.timelineMonths != null ? `${lead.timelineMonths} months` : null],
    ["Loan", lead.loanStatus],
    ["Purpose", lead.purpose],
    ["Decides", lead.decisionMaker],
    ["Site visit", lead.visitSlotText],
    ["Enquiries", `${lead.enquiryCount} (${lead.sources.join(", ")})`],
    ["Consent", lead.consentSource],
    ["In Kipps", lead.kippsSyncedAt ? when.format(new Date(lead.kippsSyncedAt)) : lead.isSimulated ? "never (simulated)" : "not yet"],
  ];

  return (
    <>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-5xl leading-[1.05] sm:text-6xl">{lead.firstName ?? "No name"}</h1>
          <p className="mt-3 font-mono text-soft">
            <a href={`tel:${lead.phone}`} className="underline-offset-4 hover:text-ink hover:underline">
              {formatPhone(lead.phone)}
            </a>
            {lead.isSimulated ? <span className="ml-3 font-sans text-sm text-faint">simulated lead</span> : null}
          </p>
        </div>
        <div className="text-right">
          <div className="flex items-center justify-end gap-3">
            <TierBadge tier={lead.tier} />
            <span className="text-soft">{STAGE_LABEL[lead.stage] ?? lead.stage}</span>
          </div>
          <p className="mt-2 font-display text-6xl tabular-nums">{lead.leadScore ?? "–"}</p>
          <p className="text-sm text-soft">score out of 100</p>
        </div>
      </div>

      {lead.whyHot || lead.junkReason ? (
        <p className="mt-8 max-w-[70ch] border-l-2 border-ink pl-4 text-lg leading-relaxed">
          {lead.whyHot ?? (lead.junkReason ? (JUNK_TEXT[lead.junkReason] ?? lead.junkReason) : "")}
        </p>
      ) : null}

      <div className="mt-14 grid gap-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section>
          <h2 className="font-display text-3xl">How the score adds up</h2>
          {signals.length === 0 ? (
            <p className="mt-4 text-soft">Not scored yet. The score comes once the WhatsApp agent saves the buyer&apos;s answers.</p>
          ) : (
            <table className="mt-5 w-full border-collapse text-left text-[15px]">
              <tbody>
                {signals.map((sig) => (
                  <tr key={sig.key} className="border-b border-line align-top">
                    <td className="py-2.5 pr-4">{sig.label}</td>
                    <td className="py-2.5 pr-4 text-sm text-soft">{sig.why}</td>
                    <td className="w-28 py-2.5">
                      <div className="flex items-center justify-end gap-2">
                        <div className="h-1.5 w-12 rounded-full bg-chip" aria-hidden>
                          <div className="h-1.5 rounded-full bg-ink" style={{ width: `${(sig.points / sig.max) * 100}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums">
                          {sig.points}
                          <span className="text-faint">/{sig.max}</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {kippsQ?.score != null || kippsQ?.tier ? (
            <p className="mt-4 text-sm text-soft">
              Kipps Lead Qualification said {kippsQ.tier ?? "–"}
              {kippsQ.score != null ? ` (${kippsQ.score})` : ""}. Our rubric decides the tier; Kipps&apos; label is kept for comparison.
            </p>
          ) : null}

          <h2 className="mt-14 font-display text-3xl">What happened</h2>
          <ol className="mt-5 border-l border-line">
            {lead.events.map((e) => (
              <li key={e.id} className="relative pb-5 pl-6">
                <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-ink" aria-hidden />
                <p className="text-sm text-faint">{when.format(new Date(e.createdAt))}</p>
                <p>
                  {EVENT_TEXT[e.type] ?? e.type}
                  {eventDetail(e) ? <span className="text-soft"> · {eventDetail(e)}</span> : null}
                </p>
              </li>
            ))}
            {lead.events.length === 0 ? <li className="pl-6 text-soft">Nothing logged yet.</li> : null}
          </ol>
        </section>

        <aside>
          <h2 className="font-display text-3xl">Details</h2>
          <dl className="mt-5 divide-y divide-line border-y border-line text-[15px]">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-6 py-2.5">
                <dt className="text-soft">{label}</dt>
                <dd className="text-right">{value ?? <span className="text-faint">–</span>}</dd>
              </div>
            ))}
          </dl>

          {lead.escalations.length > 0 ? (
            <>
              <h2 className="mt-12 font-display text-3xl">Rep follow-up</h2>
              <ul className="mt-5 space-y-3">
                {lead.escalations.map((esc) => (
                  <li key={esc.id} className="rounded-2xl border border-line px-4 py-3">
                    <p className="font-medium">
                      {esc.rep.name}
                      {esc.rep.isBackup ? <span className="font-normal text-soft"> (backup)</span> : null}
                    </p>
                    <p className="text-sm text-soft">
                      {esc.status === "ACKED" && esc.ackedAt
                        ? `Called · ${when.format(new Date(esc.ackedAt))}`
                        : esc.status === "ESCALATED"
                          ? "Did not confirm in time"
                          : `Waiting · due ${when.format(new Date(esc.dueAt))}`}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </aside>
      </div>
    </>
  );
}
