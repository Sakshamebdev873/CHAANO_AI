"use client";

import { useActionState, useRef } from "react";
import { backupOptions } from "@/lib/backup-minutes";
import { type BackupState, saveBackupMinutes } from "./actions";

/** "Backup gets the lead after" select. Saves as soon as a new time is picked. */
export function BackupMinutes({ current }: { current: number }) {
  const [state, action, pending] = useActionState<BackupState, FormData>(saveBackupMinutes, {});
  const form = useRef<HTMLFormElement>(null);

  return (
    <form ref={form} action={action} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label htmlFor="backup-min" className="text-[13.5px] text-soft">
        Backup gets the lead after
      </label>
      <select
        id="backup-min"
        name="minutes"
        defaultValue={String(current)}
        disabled={pending}
        onChange={() => form.current?.requestSubmit()}
        className="dash-select"
      >
        {backupOptions(current).map((m) => (
          <option key={m} value={m}>
            {m} min
          </option>
        ))}
      </select>
      <span aria-live="polite" className="text-[12.5px]">
        {pending ? (
          <span className="text-faint">Saving…</span>
        ) : state.error ? (
          <span className="dash-err">{state.error}</span>
        ) : state.saved != null ? (
          <span className="text-[#9fe0b8]">Saved</span>
        ) : null}
      </span>
    </form>
  );
}
