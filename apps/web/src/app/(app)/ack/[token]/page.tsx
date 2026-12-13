import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { formatPhone } from "@/lib/api";
import { serverApi, serverPost } from "@/lib/server-api";

export const metadata: Metadata = { title: "Confirm call | Chhaano", robots: { index: false } };

interface AckView {
  status: "PENDING" | "ACKED" | "ESCALATED";
  dueAt: string;
  ackedAt: string | null;
  rep: string;
  lead: { firstName: string | null; phone: string; whyHot: string | null; visitSlotText: string | null };
}

/**
 * The rep's one-tap "Call kar liya ✅" (web fallback for the WhatsApp button). Public on purpose:
 * the rep opens it from the card without logging in. The signed token in the URL is the only key.
 */
export default function AckPage({ params }: PageProps<"/ack/[token]">) {
  return (
    <main className="mx-auto max-w-xl px-5 pb-24 pt-16 sm:px-8">
      <Suspense fallback={<p className="text-faint">Loading…</p>}>
        <AckCard params={params} />
      </Suspense>
    </main>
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

  return (
    <>
      {!view ? (
        <>
          <h1 className="font-display text-5xl leading-[1.05]">Link not valid</h1>
          <p className="mt-4 leading-relaxed text-soft">This confirm link is wrong or has expired. Open the latest card on WhatsApp.</p>
        </>
      ) : (
        <>
          <p className="text-sm uppercase tracking-[0.14em] text-soft">Hot buyer for {view.rep}</p>
          <h1 className="mt-3 font-display text-5xl leading-[1.05]">{view.lead.firstName ?? "Buyer"}</h1>
          <p className="mt-3">
            <a href={`tel:${view.lead.phone}`} className="font-mono text-xl underline underline-offset-4">
              {formatPhone(view.lead.phone)}
            </a>
          </p>
          {view.lead.whyHot ? <p className="mt-6 border-l-2 border-ink pl-4 leading-relaxed">{view.lead.whyHot}</p> : null}
          {view.lead.visitSlotText ? <p className="mt-3 text-soft">Site visit: {view.lead.visitSlotText}</p> : null}

          {view.status === "ACKED" ? (
            <p className="mt-10 rounded-2xl border border-ink px-5 py-4 text-lg">Done. Thanks for calling {view.lead.firstName ?? "the buyer"}.</p>
          ) : (
            <form action={confirm} className="mt-10">
              <button type="submit" className="w-full rounded-full bg-ink px-6 py-4 text-lg font-medium text-paper hover:bg-ink/85">
                Call kar liya ✅
              </button>
              <p className="mt-3 text-center text-sm text-soft">
                {view.status === "ESCALATED" ? "The backup rep was alerted too. Confirm anyway so they don't call twice." : "Tap after you have spoken to the buyer."}
              </p>
            </form>
          )}
        </>
      )}
    </>
  );
}
