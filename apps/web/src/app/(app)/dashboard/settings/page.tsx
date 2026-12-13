import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { WorkspaceInfo } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Settings | Chhaano" };

export default function SettingsPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">One shared team workspace</p>
          <h1 className="dash-h1">Settings</h1>
        </div>
      </div>

      <Suspense fallback={<p className="text-faint">Checking connections…</p>}>
        <Connections />
      </Suspense>

      <div className="grid gap-4 md:grid-cols-3">
        {(
          [
            ["Project and scoring", "The project the agent sells, and how buyers are scored.", "/dashboard/agent", "Open WhatsApp agent"],
            ["Reps and backup", "Who gets Hot leads, and how long before the backup does.", "/dashboard/team", "Open Team & routing"],
            ["Your account", "Your name, password, and logging out.", "/dashboard/profile", "Open your profile"],
          ] as const
        ).map(([title, text, href, cta]) => (
          <section key={href} className="dash-panel flex flex-col gap-3">
            <h2 className="text-xl font-medium tracking-tight">{title}</h2>
            <p className="flex-1 text-sm text-soft">{text}</p>
            <Link href={href} className="dash-btn self-start">
              {cta}
            </Link>
          </section>
        ))}
      </div>

      <section className="dash-panel" aria-labelledby="data-t">
        <h2 id="data-t" className="text-xl font-medium tracking-tight">
          Demo data
        </h2>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-soft">
          The 500 simulated leads are scored with the real rubric but never sent to Kipps or WhatsApp. To load them again from scratch, run{" "}
          <code className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-sm text-ink">pnpm simulate</code> on the API. It only replaces simulated leads; real leads stay.
        </p>
      </section>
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
    <section className="dash-panel" aria-labelledby="conn-t">
      <h2 id="conn-t" className="text-xl font-medium tracking-tight">
        Connections
      </h2>
      {ws == null ? <p className="mt-2 text-sm text-stop">Can&apos;t reach the Chhaano API, so these can&apos;t be checked.</p> : null}
      <ul className="mt-3">
        {rows.map(([name, text, on]) => (
          <li key={name} className="flex flex-wrap items-center gap-4 border-t border-line py-3.5">
            <span className="min-w-0 flex-1">
              <b className="block font-medium">{name}</b>
              <span className="block text-sm text-soft">{text}</span>
            </span>
            <span className={`flex items-center gap-2 text-sm ${on ? "" : "text-soft"}`}>
              <span className={`h-2 w-2 rounded-full ${on ? "bg-[#9fe0b8]" : "bg-white/35"}`} aria-hidden />
              {on == null ? "Unknown" : on ? "Connected" : "Not set up"}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-soft">Keys live in the API&apos;s environment, never in the browser.</p>
    </section>
  );
}
