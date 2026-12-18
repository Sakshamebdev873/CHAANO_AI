import { bhkLabel } from "@chhaano/shared";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FractalGlass } from "@/components/fractal-glass";
import { glassFonts } from "@/components/glass-fonts";
import { formatPhone } from "@/lib/api";
import { buyingText } from "@/lib/buying";
import { serverApi, serverPost } from "@/lib/server-api";
import "../../dashboard/dash.css";
import { TimeLeftBar } from "./time-left-bar";

export const metadata: Metadata = { title: "Confirm call | Chhaano", robots: { index: false } };

interface AckView {
  status: "PENDING" | "ACKED" | "ESCALATED";
  createdAt: string;
  dueAt: string;
  ackedAt: string | null;
  rep: string;
  lead: {
    firstName: string | null;
    phone: string;
    whyHot: string | null;
    visitSlotText: string | null;
    bhk: string | null;
    location: string | null;
    budget: string | null;
    timelineMonths: number | null;
  };
}

/**
 * The rep's one-tap "Call kar liya ✅" (web fallback for the WhatsApp button). Public on purpose:
 * the rep opens it from the card without logging in. The signed token in the URL is the only key.
 * No dashboard layout here, so it brings the glass theme and fonts itself.
 */
export default function AckPage({ params }: PageProps<"/ack/[token]">) {
  return (
    <div className={`dash ${glassFonts}`}>
      <div className="dash-bg" aria-hidden="true">
        <FractalGlass intensity={0.6} />
      </div>
      <main className="mx-auto box-border w-full max-w-[420px] px-4 pb-16 pt-10">
        <p className="mb-4 text-center text-[15px] font-semibold tracking-tight">Chhaano</p>
        <Suspense fallback={<p className="dash-c dash-empty">Loading…</p>}>
          <AckCard params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function AckCard({ params }: { params: PageProps<"/ack/[token]">["params"] }) {
  const { token } = await params;

  let view: AckView | null = null;
  try {
    view = await serverApi<AckView>(`/api/ack/${encodeURIComponent(token)}`);
  } catch {
    view = null;
  }

  async function confirm() {
    "use server";
    await serverPost("/api/ack", { token });
    redirect(`/ack/${encodeURIComponent(token)}`);
  }

  if (!view) {
    return (
      <section className="dash-c dash-in">
        <div className="dash-c-b grid gap-2 py-6">
          <h1 className="dash-h1">Link not valid</h1>
          <p className="text-soft">This confirm link is wrong or has expired. Open the latest card on WhatsApp.</p>
        </div>
      </section>
    );
  }

  const name = view.lead.firstName ?? "Buyer";
  const all: [string, string | null][] = [
    ["Wants", [view.lead.bhk && bhkLabel(view.lead.bhk), view.lead.location].filter(Boolean).join(" · ") || null],
    ["Budget", view.lead.budget],
    ["Buying", buyingText(view.lead.timelineMonths)],
    ["Site visit", view.lead.visitSlotText],
  ];
  const rows = all.filter((r): r is [string, string] => r[1] != null && r[1] !== "");

  return (
    <section className="dash-c dash-in" aria-labelledby="buyer-t">
      <div className="dash-c-h">
        <span className="dash-label">Hot buyer for {view.rep}</span>
        <span className="dash-t dash-t-HOT">Hot</span>
      </div>

      <div className="dash-c-b grid gap-4">
        <div>
          <h1 id="buyer-t" className="dash-h1 text-[28px]">
            {name}
          </h1>
          <a href={`tel:${view.lead.phone}`} className="mt-1 inline-block font-mono text-[17px] underline underline-offset-4">
            {formatPhone(view.lead.phone)}
          </a>
        </div>

        {view.status !== "ACKED" ? <TimeLeftBar createdAt={view.createdAt} dueAt={view.dueAt} escalated={view.status === "ESCALATED"} /> : null}

        {view.lead.whyHot ? <p className="dash-quote text-[14px]">{view.lead.whyHot}</p> : null}

        {rows.length > 0 ? (
          <dl className="dash-dl text-[13.5px]">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        {view.status === "ACKED" ? (
          <p className="rounded-[10px] border border-[rgba(159,224,184,0.3)] px-4 py-3 text-[15px] text-[#9fe0b8]">
            Done. Thanks for calling {view.lead.firstName ?? "the buyer"}.
          </p>
        ) : (
          <form action={confirm} className="grid gap-2">
            <a href={`tel:${view.lead.phone}`} className="dash-btn w-full justify-center py-3 text-[15px]">
              Call {name}
            </a>
            <button type="submit" className="dash-btn dash-btn-pri w-full justify-center py-3 text-[15px]">
              Call kar liya ✅
            </button>
            <p className="dash-note text-center">
              {view.status === "ESCALATED"
                ? "The backup rep was alerted too. Confirm anyway so they don't call twice."
                : "Tap after you have spoken to the buyer."}
            </p>
          </form>
        )}
      </div>
    </section>
  );
}
