import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintButton } from "@/components/print-button";
import { CONSENT_TEXT, EVENT_TEXT, FEEDBACK_TEXT, when } from "@/lib/lead-detail";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Lead registration proof | Chhaano" };

interface ProofPack {
  broker: { name: string; rera: string };
  lead: { name: string | null; phoneMasked: string; project: string };
  firstEnquiryAt: string;
  firstContactAt: string | null;
  enquiries: { source: string; at: string }[];
  consents: { kind: string; source: string; at: string }[];
  visit: { slot: string | null; confirmationSentAt: string | null; attendedAt: string | null; feedback: string | null };
  timeline: { type: string; at: string }[];
  generatedAt: string;
  sha256: string;
}

export default function ProofPage({ params }: PageProps<"/dashboard/leads/[id]/proof">) {
  return (
    <main className="dash-page">
      <Suspense fallback={<p className="text-faint">Loading proof…</p>}>
        <ProofView params={params} />
      </Suspense>
    </main>
  );
}

const t = (iso: string | null) => (iso ? when.format(new Date(iso)) : "–");

async function ProofView({ params }: { params: PageProps<"/dashboard/leads/[id]/proof">["params"] }) {
  await requireSession();
  const { id } = await params;
  let pack: ProofPack;
  try {
    ({ pack } = await serverApi<{ pack: ProofPack }>(`/api/leads/${encodeURIComponent(id)}/proof`));
  } catch {
    notFound();
  }

  const facts: [string, string][] = [
    ["Broker", `${pack.broker.name} · MahaRERA agent ${pack.broker.rera}`],
    ["Buyer", `${pack.lead.name ?? "No name"} · ${pack.lead.phoneMasked}`],
    ["Project", pack.lead.project],
    ["First enquiry", t(pack.firstEnquiryAt)],
    ["First contact by broker", t(pack.firstContactAt)],
    ["Site visit", pack.visit.slot ?? "–"],
    ["Visit confirmation sent", t(pack.visit.confirmationSentAt)],
    ["Buyer arrived (own tap)", t(pack.visit.attendedAt)],
    ["Buyer's feedback", pack.visit.feedback ? (FEEDBACK_TEXT[pack.visit.feedback] ?? pack.visit.feedback) : "–"],
  ];

  return (
    <article className="proof dash-c dash-in mx-auto w-full max-w-[860px]" aria-labelledby="proof-t">
      <div className="dash-c-h proof-noprint">
        <Link href={`/dashboard/leads/${encodeURIComponent(id)}`}>← Back to lead</Link>
        <PrintButton />
      </div>
      <div className="dash-c-b grid grid-cols-[minmax(0,1fr)] gap-6">
        <header>
          <p className="dash-label">CP Shield</p>
          <h1 id="proof-t" className="dash-h1">
            Lead registration proof
          </h1>
          <p className="mt-1 text-[13px] text-soft">Records kept by Chhaano as they happened. Times in IST.</p>
        </header>

        <dl className="dash-dl text-[13.5px]">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <section aria-labelledby="enq-t">
          <h2 id="enq-t" className="dash-h2 mb-2">
            Enquiries
          </h2>
          <div className="dash-scroll">
            <table className="dash-tb">
              <tbody>
                {pack.enquiries.map((e, i) => (
                  <tr key={`${e.at}-${i}`}>
                    <td className="nw w-[190px] font-mono text-[12px]">{t(e.at)}</td>
                    <td>{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="con-t">
          <h2 id="con-t" className="dash-h2 mb-2">
            Consent log
          </h2>
          {pack.consents.length === 0 ? (
            <p className="text-faint">No consent recorded.</p>
          ) : (
            <div className="dash-scroll">
              <table className="dash-tb">
                <tbody>
                  {pack.consents.map((c, i) => (
                    <tr key={`${c.at}-${i}`}>
                      <td className="nw w-[190px] font-mono text-[12px]">{t(c.at)}</td>
                      <td>{CONSENT_TEXT[c.kind] ?? c.kind}</td>
                      <td className="soft">{c.source.replace(/_/g, " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="tl-t">
          <h2 id="tl-t" className="dash-h2 mb-2">
            Timeline
          </h2>
          <div className="dash-scroll">
            <table className="dash-tb">
              <tbody>
                {pack.timeline.map((e, i) => (
                  <tr key={`${e.at}-${i}`}>
                    <td className="nw w-[190px] font-mono text-[12px]">{t(e.at)}</td>
                    <td>{EVENT_TEXT[e.type] ?? e.type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="border-t border-line pt-3 text-[12px] text-faint">
          <p>Generated {t(pack.generatedAt)}</p>
          <p className="mt-1 break-all font-mono">SHA-256 {pack.sha256}</p>
          <p className="mt-1">The hash covers every record above (not the print time). Issue the pack again later: the same hash means nothing was changed.</p>
        </footer>
      </div>
    </article>
  );
}
