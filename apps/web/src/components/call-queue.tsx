"use client";

import Link from "next/link";
import { type EscalationRow, type RepRow, type WorkspaceInfo, formatPhone } from "@/lib/api";
import { timeLeft } from "@/lib/time-left";
import { nf, useNow, usePoll } from "@/lib/use-poll";
import { MarkCalledButton } from "./mark-called-button";

/** The rep's working list (B): every Hot lead waiting on a call, most urgent first, with the timer. */
export function CallQueue() {
  const esc = usePoll<{ escalations: EscalationRow[] }>("/api/admin/escalations", 5000);
  const reps = usePoll<{ reps: RepRow[] }>("/api/admin/reps", 15_000);
  const ws = usePoll<WorkspaceInfo>("/api/admin/workspace", 30_000);
  const now = useNow();
  const rows = esc.data?.escalations ?? [];
  const minutes = ws.data?.escalationMinutes;

  return (
    <>
      <section className="dash-c dash-in" aria-labelledby="queue-t">
        <div className="dash-c-h">
          <h2 id="queue-t" className="dash-h2">
            Waiting on a call {esc.data ? <span className="ml-1 font-mono text-faint">{nf.format(rows.length)}</span> : null}
          </h2>
          <span className="dash-note">Most urgent first</span>
        </div>
        {rows.length === 0 ? (
          <p className="dash-empty">
            {esc.error ? <span className="dash-err">{esc.error}</span> : esc.data ? "Nobody is waiting on a call. New Hot leads show up here within seconds." : "Loading the queue…"}
          </p>
        ) : (
          <div className="dash-scroll">
            <table className="dash-tb min-w-[980px]">
              <thead>
                <tr>
                  <th>Buyer</th>
                  <th>Phone</th>
                  <th>Why Hot</th>
                  <th className="r">Score</th>
                  <th>Rep</th>
                  <th>Time left</th>
                  <th className="r">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const t = timeLeft(e.createdAt, e.dueAt, now ?? Date.parse(e.createdAt));
                  const late = t.late || e.status === "ESCALATED";
                  return (
                    <tr key={e.id} className={late ? "flag" : undefined}>
                      <td className="nw">
                        <Link href={`/dashboard/leads/${e.lead.id}`} className="row-link">
                          {e.lead.firstName ?? "No name"}
                        </Link>
                        {/* On a phone the last column is off screen, and calling is what the rep opened this for. */}
                        <span className="mt-1.5 flex gap-1.5 sm:hidden">
                          <a href={`tel:${e.lead.phone}`} className="dash-btn dash-btn-sm dash-btn-pri">
                            Call
                          </a>
                          <MarkCalledButton escalationId={e.id} onDone={esc.reload} className="dash-btn dash-btn-sm" />
                        </span>
                      </td>
                      <td className="nw font-mono text-[12.5px] text-soft">{formatPhone(e.lead.phone)}</td>
                      <td className="soft max-w-[34ch]">{e.lead.whyHot ?? ""}</td>
                      <td className="r">{e.lead.leadScore ?? "–"}</td>
                      <td className="nw">
                        {e.rep.name}
                        {e.rep.isBackup ? <span className="soft"> · backup</span> : null}
                      </td>
                      <td className="w-[150px]">
                        <span className={`text-[12.5px] ${late ? "dash-err" : "soft"}`}>{e.status === "ESCALATED" ? `With backup · ${t.text}` : t.text}</span>
                        <span className={`dash-bar mt-1 ${late ? "late" : ""}`} aria-hidden>
                          <i style={{ width: `${t.pct}%` }} />
                        </span>
                      </td>
                      <td className="r">
                        <span className="hidden gap-1.5 sm:inline-flex">
                          <a href={`tel:${e.lead.phone}`} className="dash-btn dash-btn-sm dash-btn-pri">
                            Call
                          </a>
                          <MarkCalledButton escalationId={e.id} onDone={esc.reload} className="dash-btn dash-btn-sm" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="dash-grid lg:grid-cols-2">
        <section className="dash-c" aria-labelledby="how-t">
          <div className="dash-c-h">
            <h2 id="how-t" className="dash-h2">
              How the queue works
            </h2>
            <Link href="/dashboard/team">Change the backup time →</Link>
          </div>
          <ol className="dash-c-b grid gap-2.5 text-[13.5px]">
            <li>
              <b className="font-medium">A lead turns Hot.</b> <span className="text-soft">The rep gets a WhatsApp card and the timer starts.</span>
            </li>
            <li>
              <b className="font-medium">The rep calls and taps &ldquo;Call kar liya&rdquo;</b>{" "}
              <span className="text-soft">on the card, or someone here presses Mark called. The lead leaves the queue.</span>
            </li>
            <li>
              <b className="font-medium">{minutes != null ? `No call in ${minutes} min?` : "No call in time?"}</b>{" "}
              <span className="text-soft">The backup rep gets the same card and the row turns red.</span>
            </li>
          </ol>
        </section>

        <section className="dash-c" aria-labelledby="today-t">
          <div className="dash-c-h">
            <h2 id="today-t" className="dash-h2">
              Called today
            </h2>
            <span className="dash-note">Since midnight IST</span>
          </div>
          {!reps.data ? (
            <p className="dash-empty">{reps.error ? <span className="dash-err">{reps.error}</span> : "Loading…"}</p>
          ) : reps.data.reps.length === 0 ? (
            <p className="dash-empty">No reps yet. Add them on the API with pnpm seed.</p>
          ) : (
            <div className="dash-scroll">
              <table className="dash-tb">
                <thead>
                  <tr>
                    <th>Rep</th>
                    <th className="r">Called today</th>
                    <th className="r">Median time</th>
                    <th className="r">Waiting</th>
                  </tr>
                </thead>
                <tbody>
                  {reps.data.reps.map((r) => (
                    <tr key={r.id}>
                      <td className="nw">
                        {r.name}
                        {r.isBackup ? <span className="soft"> · backup</span> : null}
                      </td>
                      <td className="r">{nf.format(r.ackedToday)}</td>
                      <td className="r">{r.medianAckMinutesToday != null ? `${r.medianAckMinutesToday} min` : "–"}</td>
                      <td className="r">{nf.format(r.pending)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
