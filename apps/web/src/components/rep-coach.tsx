"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import type { Coach } from "@/lib/lead-detail";

/** What to say to this buyer on the call. The last sheet comes from the timeline; the button makes a fresh one. */
export function RepCoach({ leadId, last, lastAt }: { leadId: string; last: Coach | null; lastAt: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const prepare = async () => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/leads/${encodeURIComponent(leadId)}/coach`, { method: "POST" }, "");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't prepare the call.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dash-c dash-in" aria-labelledby="coach-t" aria-busy={busy}>
      <div className="dash-c-h">
        <h2 id="coach-t" className="dash-h2">
          Call coach
        </h2>
        <button type="button" className="dash-btn" onClick={prepare} disabled={busy}>
          {busy ? "Preparing…" : last ? "Prepare again" : "Prepare the call"}
        </button>
      </div>
      {last ? (
        <div className="dash-c-b grid gap-4">
          <div>
            <p className="dash-label">Say first</p>
            <p className="dash-quote mt-1 text-[14.5px]">{last.opener}</p>
          </div>
          {last.blockers.length ? (
            <div>
              <p className="dash-label">What may stop them, and what to say</p>
              <ul className="mt-1 grid gap-2">
                {last.blockers.map((b, i) => (
                  <li key={i}>
                    <span className="font-medium">{b.point}</span>
                    <span className="block text-soft">{b.say}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Lines title="They care about" items={last.wants} />
            <Lines title="Still to ask" items={last.ask} />
            <Lines title="Don't say" items={last.avoid} />
          </div>
          <p className="text-[12px] text-faint">
            {last.source === "llm"
              ? `Written by AI from the saved answers${last.chatMessages ? ` and the last ${last.chatMessages} chat messages` : ""}. It does not change the score.`
              : "Built from the saved answers, without AI."}
            {lastAt ? ` ${lastAt}` : ""}
          </p>
        </div>
      ) : (
        <p className="dash-empty">How to open the call, what may stop this buyer, and what to say about it.</p>
      )}
    </section>
  );
}

function Lines({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="dash-label">{title}</p>
      <ul className="mt-1 grid gap-1 text-[13px]">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
