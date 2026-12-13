import { DEMO_PROJECT, HOT_MIN, WARM_MIN, scoreLead } from "@chhaano/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { JUNK_TEXT } from "@/components/lead-labels";
import type { FunnelStats, WorkspaceInfo } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "WhatsApp agent | Chhaano" };

const nf = new Intl.NumberFormat("en-IN");
const lakhs = (inr: number) => (inr >= 1e7 ? `₹${+(inr / 1e7).toFixed(2)} Cr` : `₹${Math.round(inr / 1e5)} L`);

/** The rubric's 10 signals and their weights, straight from the scorer the agent's answers go through. */
const SIGNALS = scoreLead({}).signals.map((s) => ({ key: s.key, label: s.label, max: s.max }));
const TOP = Math.max(...SIGNALS.map((s) => s.max));

export default function AgentPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <Suspense fallback={<p className="dash-kicker">WhatsApp agent</p>}>
            <AgentStatus />
          </Suspense>
          <h1 className="dash-h1">
            WhatsApp <em>agent</em>
          </h1>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <div className="grid gap-4">
          <section className="dash-panel" aria-labelledby="rub-t">
            <h2 id="rub-t" className="text-xl font-medium tracking-tight">
              How a buyer is scored
            </h2>
            <p className="mt-1 text-sm text-soft">
              The agent asks about each of these on WhatsApp, in the buyer&apos;s language. Their answers add up to 100 points.
            </p>
            <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {SIGNALS.map((s) => (
                <li key={s.key} className="flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-3 text-[15px]">
                  <span>{s.label}</span>
                  <span className="flex items-center gap-2.5">
                    <span className="h-1.5 w-14 rounded-full bg-chip" aria-hidden>
                      <span className="block h-1.5 rounded-full bg-ink" style={{ width: `${(s.max / TOP) * 100}%` }} />
                    </span>
                    <span className="w-8 text-right tabular-nums">{s.max}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-6 grid gap-3 text-[15px] sm:grid-cols-3">
              <div className="rounded-2xl bg-ink px-4 py-3 text-paper">
                <b className="font-semibold">Hot</b> · {HOT_MIN} and up
                <span className="mt-0.5 block text-sm text-black/60">A rep gets it on WhatsApp</span>
              </div>
              <div className="rounded-2xl border border-ink px-4 py-3">
                <b className="font-medium">Warm</b> · {WARM_MIN} to {HOT_MIN - 1}
                <span className="mt-0.5 block text-sm text-soft">The agent follows up later</span>
              </div>
              <div className="rounded-2xl border border-line px-4 py-3">
                <b className="font-medium">Cold</b> · under {WARM_MIN}
                <span className="mt-0.5 block text-sm text-soft">Re-scored later</span>
              </div>
            </div>
          </section>

          <section className="dash-panel" aria-labelledby="junk-t">
            <h2 id="junk-t" className="text-xl font-medium tracking-tight">
              Marked junk without a call
            </h2>
            <p className="mt-1 text-sm text-soft">The number check catches the first four. The agent catches the rest from what the buyer says.</p>
            <ul className="mt-4 flex flex-wrap gap-2 text-sm">
              {Object.values(JUNK_TEXT).map((t) => (
                <li key={t} className="rounded-full border border-stop/40 px-3 py-1.5 text-stop">
                  {t}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="grid gap-4">
          <section className="dash-panel" aria-labelledby="proj-t">
            <h2 id="proj-t" className="text-xl font-medium tracking-tight">
              Project it sells
            </h2>
            <dl className="mt-3 text-[15px]">
              {(
                [
                  ["Project", DEMO_PROJECT.name],
                  ["Budget band", `${lakhs(DEMO_PROJECT.budgetMinInr)} to ${lakhs(DEMO_PROJECT.budgetMaxInr)}`],
                  ["Homes", DEMO_PROJECT.bhks.map((b) => `${b} BHK`).join(", ")],
                  ["Localities", DEMO_PROJECT.localities.join(", ")],
                  ["Possession", DEMO_PROJECT.possession === "ready" ? "Ready to move" : "Under construction"],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-t border-line py-2.5">
                  <dt className="text-soft">{k}</dt>
                  <dd className="text-right capitalize">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="dash-panel" aria-labelledby="today-t">
            <h2 id="today-t" className="text-xl font-medium tracking-tight">
              So far
            </h2>
            <Suspense fallback={<p className="mt-3 text-faint">Loading…</p>}>
              <AgentNumbers />
            </Suspense>
          </section>
        </aside>
      </div>
    </main>
  );
}

async function AgentStatus() {
  await requireSession();
  const ws = await serverApi<WorkspaceInfo>("/api/workspace").catch(() => null);
  const live = ws?.connections.whatsappAgent;
  return (
    <p className="dash-kicker flex items-center gap-2">
      <span className={`inline-block h-2 w-2 rounded-full ${live ? "bg-[#9fe0b8]" : "bg-white/35"}`} aria-hidden />
      {ws == null ? "Status unknown: API not reachable" : live ? "Live · runs on Kipps.AI" : "Not connected: set the Kipps keys on the API"}
    </p>
  );
}

async function AgentNumbers() {
  await requireSession();
  const s = await serverApi<FunnelStats>("/api/stats/funnel?scope=all").catch(() => null);
  if (!s) return <p className="mt-3 text-stop">Can&apos;t reach the Chhaano API right now.</p>;
  const v = (key: string) => s.funnel.find((f) => f.key === key)?.value ?? 0;
  const rows: [string, string][] = [
    ["Real buyers it could message", nf.format(v("real"))],
    ["Answered its questions", nf.format(v("qualified"))],
    ["Hot, sent to a rep", nf.format(s.tiers.HOT)],
    ["Site visits booked", nf.format(s.visitsBooked)],
    ["Said STOP", nf.format(s.optedOut)],
  ];
  return (
    <dl className="mt-3 text-[15px]">
      {rows.map(([k, val]) => (
        <div key={k} className="flex justify-between gap-4 border-t border-line py-2.5">
          <dt className="text-soft">{k}</dt>
          <dd className="tabular-nums">{val}</dd>
        </div>
      ))}
    </dl>
  );
}
