import type { Metadata } from "next";
import { Suspense } from "react";
import { type RepRow, type WorkspaceInfo, formatPhone, initials } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Team & routing | Chhaano" };

export default function TeamPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Who calls the Hot leads</p>
          <h1 className="dash-h1">
            Team &amp; <em>routing</em>
          </h1>
        </div>
      </div>
      <Suspense fallback={<p className="text-faint">Loading the team…</p>}>
        <Team />
      </Suspense>
    </main>
  );
}

async function Team() {
  await requireSession();
  const [repsRes, ws] = await Promise.all([serverApi<{ reps: RepRow[] }>("/api/reps").catch(() => null), serverApi<WorkspaceInfo>("/api/workspace").catch(() => null)]);
  if (!repsRes) return <p className="text-stop">Can&apos;t reach the Chhaano API right now.</p>;
  const reps = repsRes.reps;
  const minutes = ws?.escalationMinutes ?? 15;
  const backup = reps.find((r) => r.isBackup);

  const steps: [string, string][] = [
    ["The agent scores the buyer Hot", "Only Hot leads reach a rep. Warm, cold and junk never ring a phone."],
    ["The next rep gets a WhatsApp card", "With the buyer's answers, why they're Hot, and a one-tap \"I called\" link."],
    [`No call confirmed in ${minutes} min? Backup`, backup ? `${backup.name} gets the same card, and the first rep's lead is marked missed.` : "Add a backup rep so missed leads still get a call."],
    ["Every step is logged", "Open any lead to see who got it, when, and when they called."],
  ];

  return (
    <>
      <section className="dash-panel !px-0 !pb-2" aria-labelledby="reps-t">
        <h2 id="reps-t" className="px-6 text-xl font-medium tracking-tight">
          Reps
        </h2>
        {reps.length === 0 ? (
          <p className="px-6 pt-3 text-soft">No reps yet. Add them in the API seed (pnpm seed) with their WhatsApp numbers.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[15px]">
              <thead className="text-xs uppercase tracking-[0.08em] text-soft">
                <tr className="border-b border-line">
                  <th className="px-6 py-3 font-normal">Rep</th>
                  <th className="py-3 pr-4 font-normal">Role</th>
                  <th className="py-3 pr-4 text-right font-normal">Waiting now</th>
                  <th className="py-3 pr-4 text-right font-normal">Called</th>
                  <th className="py-3 pr-4 text-right font-normal">Missed</th>
                  <th className="py-3 pr-6 text-right font-normal">Median time to call</th>
                </tr>
              </thead>
              <tbody>
                {reps.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="px-6 py-3">
                      <span className="flex items-center gap-3">
                        <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-white/10 text-xs font-semibold" aria-hidden>
                          {initials(r.name)}
                        </span>
                        <span>
                          <span className="block font-medium">{r.name}</span>
                          <span className="block font-mono text-[13px] text-soft">{formatPhone(r.phone)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="py-3 pr-4">{r.isBackup ? "Backup" : "Sales rep"}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{r.pending}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{r.acked}</td>
                    <td className={`py-3 pr-4 text-right tabular-nums ${r.missed ? "text-stop" : ""}`}>{r.missed}</td>
                    <td className="py-3 pr-6 text-right tabular-nums">{r.medianAckMinutes != null ? `${r.medianAckMinutes} min` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dash-panel" aria-labelledby="route-t">
        <h2 id="route-t" className="text-xl font-medium tracking-tight">
          What happens to a Hot lead
        </h2>
        <ol className="mt-4 grid gap-2.5 md:grid-cols-2">
          {steps.map(([title, text], i) => (
            <li key={title} className="flex gap-3.5 rounded-2xl border border-line p-4">
              <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-white/10 text-xs" aria-hidden>
                {i + 1}
              </span>
              <span>
                <b className="block font-medium">{title}</b>
                <span className="mt-0.5 block text-sm text-soft">{text}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-soft">The {minutes}-minute window is ESCALATION_MINUTES on the API.</p>
      </section>
    </>
  );
}
