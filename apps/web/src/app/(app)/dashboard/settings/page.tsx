import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { FunnelStats, WorkspaceInfo } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Settings | Chhaano" };

const nf = new Intl.NumberFormat("en-IN");

const SECTIONS = [
  ["Scoring and junk", "How buyers are scored", "/dashboard/agent"],
  ["Reps and backup", "Who calls, and the backup time", "/dashboard/team"],
  ["Your account", "Name, password, log out", "/dashboard/profile"],
] as const;

export default function SettingsPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Settings</h1>
          <p className="dash-sub">One shared workspace for the whole team. Each setting lives on the page it changes.</p>
        </div>
      </div>

      <div className="dash-grid dash-in lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav className="dash-c" aria-labelledby="sec-t">
          <div className="dash-c-h">
            <h2 id="sec-t" className="dash-h2">
              Where to change things
            </h2>
          </div>
          <ul className="grid p-1.5">
            {SECTIONS.map(([title, text, href]) => (
              <li key={href}>
                <Link href={href} className="block rounded-[8px] px-3 py-2.5 hover:bg-white/5">
                  <span className="block text-[13.5px] font-medium">{title} →</span>
                  <span className="block text-[12.5px] text-faint">{text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="dash-grid">
          <Suspense fallback={<p className="dash-c dash-empty">Checking connections…</p>}>
            <Connections />
          </Suspense>
          <Suspense fallback={<DemoData simulated={null} />}>
            <DemoDataWithCount />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function Connections() {
  await requireSession();
  const ws = await serverApi<WorkspaceInfo>("/api/workspace").catch(() => null);
  const rows: [string, string, boolean | null][] = [
    ["Kipps.AI", "Keeps every buyer as a Kipps contact and runs the agents.", ws?.connections.kipps ?? null],
    ["WhatsApp agent", "Chats with each new buyer and saves their answers here.", ws?.connections.whatsappAgent ?? null],
    ["Voice call", "Calls buyers who never reply on WhatsApp.", ws?.connections.voice ?? null],
    ["File storage", "Keeps each uploaded list, private, with signed download links.", ws?.connections.storage ?? null],
  ];
  return (
    <section className="dash-c" aria-labelledby="conn-t">
      <div className="dash-c-h">
        <h2 id="conn-t" className="dash-h2">
          Connections
        </h2>
        <span className="dash-note">Keys live in the API&apos;s environment, never in the browser</span>
      </div>
      {ws == null ? <p className="dash-empty dash-err">Can&apos;t reach the Chhaano API, so these can&apos;t be checked.</p> : null}
      <table className="dash-tb">
        <thead>
          <tr>
            <th>Service</th>
            <th>What it does</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, text, on]) => (
            <tr key={name}>
              <td className="nw font-medium">{name}</td>
              <td className="soft">{text}</td>
              <td className="nw">
                <span className={`inline-flex items-center gap-2 ${on ? "" : "text-soft"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-[#9fe0b8]" : "bg-white/35"}`} aria-hidden />
                  {on == null ? "Unknown" : on ? "Connected" : "Not set up"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

async function DemoDataWithCount() {
  await requireSession();
  const s = await serverApi<FunnelStats>("/api/stats/funnel?scope=simulated").catch(() => null);
  return <DemoData simulated={s ? (s.funnel.find((f) => f.key === "unique")?.value ?? 0) : null} />;
}

function DemoData({ simulated }: { simulated: number | null }) {
  return (
    <section className="dash-c" aria-labelledby="data-t">
      <div className="dash-c-h">
        <h2 id="data-t" className="dash-h2">
          Demo data
        </h2>
        <span className="dash-note">{simulated != null ? `${nf.format(simulated)} simulated leads now` : " "}</span>
      </div>
      <p className="dash-c-b max-w-[72ch] text-[13.5px] leading-relaxed text-soft">
        Simulated leads are scored with the real rubric but never sent to Kipps or WhatsApp. To load them again from scratch, run{" "}
        <code className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[12.5px] text-ink">pnpm simulate</code> on the API. It only replaces simulated
        leads; real leads stay.
      </p>
    </section>
  );
}
