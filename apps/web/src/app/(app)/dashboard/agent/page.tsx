import { HOT_MIN, WARM_MIN, scoreLead } from "@chhaano/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { JUNK_TEXT } from "@/components/lead-labels";
import type { FunnelStats, WorkspaceInfo } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "WhatsApp agent | Chhaano" };

const nf = new Intl.NumberFormat("en-IN");

/** The rubric's signals and their weights, straight from the scorer the agent's answers go through. */
const SIGNALS = scoreLead({}).signals.map((s) => ({ key: s.key, label: s.label, max: s.max }));
const TOP = Math.max(...SIGNALS.map((s) => s.max));
const TOTAL = SIGNALS.reduce((n, s) => n + s.max, 0);

const TIERS = [
  { tier: "HOT", name: "Hot", range: `${HOT_MIN} and up`, what: "A rep gets it on WhatsApp right away" },
  { tier: "WARM", name: "Warm", range: `${WARM_MIN} to ${HOT_MIN - 1}`, what: "The agent follows up later" },
  { tier: "COLD", name: "Cold", range: `Under ${WARM_MIN}`, what: "Scored again if they reply" },
] as const;

export default function AgentPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">WhatsApp agent</h1>
          <p className="dash-sub">Chats with every new buyer in their language, scores the answers and sends Hot buyers to a rep.</p>
        </div>
        <Suspense
          fallback={
            <span className="dash-live" data-off="">
              Checking…
            </span>
          }
        >
          <AgentStatus />
        </Suspense>
      </div>

      <Suspense fallback={<p className="dash-c dash-empty">Loading…</p>}>
        <AgentNumbers />
      </Suspense>

      <div className="dash-grid dash-in lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section className="dash-c" aria-labelledby="rub-t">
          <div className="dash-c-h">
            <h2 id="rub-t" className="dash-h2">
              How a buyer is scored
            </h2>
            <span className="dash-note">Answers add up to {TOTAL} points</span>
          </div>
          <table className="dash-tb">
            <thead>
              <tr>
                <th>What the agent asks about</th>
                <th>Weight</th>
                <th className="r">Points</th>
              </tr>
            </thead>
            <tbody>
              {SIGNALS.map((s) => (
                <tr key={s.key}>
                  <td>{s.label}</td>
                  <td className="w-[40%]">
                    <span className="dash-bar" aria-hidden>
                      <i style={{ width: `${(s.max / TOP) * 100}%` }} />
                    </span>
                  </td>
                  <td className="r">{s.max}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div className="dash-grid">
          <section className="dash-c" aria-labelledby="tier-t">
            <div className="dash-c-h">
              <h2 id="tier-t" className="dash-h2">
                Tiers
              </h2>
            </div>
            <table className="dash-tb">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Score</th>
                  <th>What happens</th>
                </tr>
              </thead>
              <tbody>
                {TIERS.map((t) => (
                  <tr key={t.tier}>
                    <td>
                      <span className={`dash-t dash-t-${t.tier}`}>{t.name}</span>
                    </td>
                    <td className="nw">{t.range}</td>
                    <td className="soft">{t.what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <Suspense fallback={<JunkReasons counts={null} />}>
            <JunkWithCounts />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function AgentStatus() {
  await requireSession();
  const ws = await serverApi<WorkspaceInfo>("/api/workspace").catch(() => null);
  const live = ws?.connections.whatsappAgent === true;
  return (
    <span className="dash-live" data-off={live ? undefined : ""}>
      {ws == null ? "Status unknown" : live ? "Live · Kipps.AI" : "Not connected"}
    </span>
  );
}

async function AgentNumbers() {
  await requireSession();
  const s = await serverApi<FunnelStats>("/api/stats/funnel?scope=all").catch(() => null);
  if (!s) return <p className="dash-c dash-empty dash-err">Can&apos;t reach the Chhaano API right now.</p>;
  const v = (key: string) => s.funnel.find((f) => f.key === key)?.value ?? 0;
  const cells: [string, number][] = [
    ["Real buyers it could message", v("real")],
    ["Answered its questions", v("qualified")],
    ["Hot, sent to a rep", s.tiers.HOT],
    ["Site visits booked", s.visitsBooked],
    ["Said STOP", s.optedOut],
  ];
  return (
    <section className="dash-c dash-kpis dash-in" aria-label="What the agent has done so far">
      {cells.map(([label, value]) => (
        <div key={label} className="dash-kpi">
          <p className="dash-label">{label}</p>
          <b>{nf.format(value)}</b>
        </div>
      ))}
    </section>
  );
}

async function JunkWithCounts() {
  await requireSession();
  const s = await serverApi<FunnelStats>("/api/stats/funnel?scope=all").catch(() => null);
  return <JunkReasons counts={s ? new Map(s.junkByReason.map((r) => [r.reason, r.count])) : null} />;
}

function JunkReasons({ counts }: { counts: Map<string, number> | null }) {
  return (
    <section className="dash-c" aria-labelledby="junk-t">
      <div className="dash-c-h">
        <h2 id="junk-t" className="dash-h2">
          Marked junk without a call
        </h2>
      </div>
      <table className="dash-tb">
        <thead>
          <tr>
            <th>Reason</th>
            <th>Caught by</th>
            <th className="r">So far</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(JUNK_TEXT).map(([key, text]) => (
            <tr key={key}>
              <td>{text}</td>
              <td className="soft">{key.startsWith("agent:") ? "The agent" : "Number check"}</td>
              <td className="r">{counts ? nf.format(counts.get(key) ?? 0) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
