"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";

/** Closes the open escalation for a lead: the rep called the buyer. Same effect as the rep's own ack link. */
export function MarkCalledButton({ escalationId, onDone, className = "dash-btn" }: { escalationId: string; onDone?: () => void; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const mark = async () => {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/escalations/${encodeURIComponent(escalationId)}/ack`, { method: "POST" }, "");
      toast.success("Marked as called");
      onDone?.();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't mark it as called.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={className} onClick={mark} disabled={busy}>
      {busy ? "Saving…" : "Mark as called"}
    </button>
  );
}
