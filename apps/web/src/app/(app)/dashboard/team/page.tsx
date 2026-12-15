import type { Metadata } from "next";
import { Suspense } from "react";
import { type RepRow, type WorkspaceInfo, formatPhone, initials } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";
import { BackupMinutes } from "./backup-minutes";

export const metadata: Metadata = { title: "Team & routing | Chhaano" };

const nf = new Intl.NumberFormat("en-IN");

export default function TeamPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <h1 className="dash-h1">Team &amp; routing</h1>
          <p className="dash-sub">Who calls the Hot leads, and how long they have before the backup does.</p>
        </div>
      </div>
      <Suspense fallback={<p className="dash-c dash-empty">Loading the team…</p>}>
        <Team />
      </Suspense>
    </main>
  );
}

async function Team() {
  await requireSession();
  const [repsRes, ws] = await Promise.all([
    serverApi<{ reps: RepRow[] }>("/api/reps").catch(() => null),
    serverApi<WorkspaceInfo>("/api/workspace").catch(() => null),
  ]);
  if (!repsRes) return <p className="dash-c dash-empty dash-err">Can&apos;t reach the Chhaano API right now.</p>;
  const reps = repsRes.reps;
  const minutes = ws?.escalationMinutes ?? null;
  const backup = reps.find((r) => r.isBackup);

  const steps: [string, string][] = [
    ["The agent scores the buyer Hot", "Only Hot leads reach a rep. Warm, cold and junk never ring a phone."],
    ["The next rep gets a WhatsApp card", "With the buyer's answers, why they're Hot, and a one-tap \"I called\" link."],
    [
      minutes != null ? `No call confirmed in ${minutes} min? Backup` : "No call confirmed in time? Backup",
      backup ? `${backup.name} gets the same card, and the first rep's lead is marked missed.` : "Add a backup rep so missed leads still get a call.",
    ],
    ["Every step is logged", "Open any lead to see who got it, when, and when they called."],
  ];

  return (
    <>
      <section className="dash-c dash-in" aria-labelledby="reps-t">
        <div className="dash-c-h">
          <h2 id="reps-t" className="dash-h2">
            Reps
          </h2>
          <span className="dash-note">All time</span>
        </div>
        {reps.length === 0 ? (
          <p className="dash-empty">No reps yet. Add them on the API with pnpm seed, with their WhatsApp numbers.</p>
        ) : (
          <div className="dash-scroll">
            <table className="dash-tb min-w-[720px]">
              <thead>
                <tr>
                  <th>Rep</th>
                  <th>Role</th>
                  <th className="r">Waiting now</th>
                  <th className="r">Called</th>
                  <th className="r">Missed</th>
                  <th className="r">Median time to call</th>
                </tr>
              </thead>
              <tbody>
                {reps.map((r) => (
                  <tr key={r.id}>
                    <td className="nw">
                      <span className="flex items-center gap-2.5">
                        <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-white/10 text-[11px] font-semibold" aria-hidden>
                          {initials(r.name)}
                        </span>
                        <span>
                          <span className="block font-medium">{r.name}</span>
                          <span className="sub font-mono">{formatPhone(r.phone)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="soft">{r.isBackup ? "Backup" : "Sales rep"}</td>
                    <td className="r">{nf.format(r.pending)}</td>
                    <td className="r">{nf.format(r.acked)}</td>
                    <td className={`r ${r.missed ? "dash-err" : ""}`}>{nf.format(r.missed)}</td>
                    <td className="r">{r.medianAckMinutes != null ? `${r.medianAckMinutes} min` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dash-c dash-in" aria-labelledby="route-t">
        <div className="dash-c-h">
          <h2 id="route-t" className="dash-h2">
            What happens to a Hot lead
          </h2>
          {minutes != null ? <BackupMinutes current={minutes} /> : <span className="dash-note dash-err">Can&apos;t load the backup time</span>}
        </div>
        <ol className="dash-c-b grid gap-2.5 md:grid-cols-2">
          {steps.map(([title, text], i) => (
            <li key={title} className="flex gap-3 rounded-[10px] border border-line p-3.5">
              <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-white/10 font-mono text-[11px]" aria-hidden>
                {i + 1}
              </span>
              <span className="text-[13.5px]">
                <b className="block font-medium">{title}</b>
                <span className="mt-0.5 block text-soft">{text}</span>
              </span>
            </li>
          ))}
        </ol>
        {minutes != null ? (
          <p className="dash-note px-4 pb-3.5">
            {ws?.escalationMinutesSource === "env"
              ? "Using the API's default. Pick a time to save it here."
              : "Saved here. Applies to leads that turn Hot from now on."}
          </p>
        ) : null}
      </section>
    </>
  );
}
