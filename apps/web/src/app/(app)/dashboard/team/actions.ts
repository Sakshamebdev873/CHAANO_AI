"use server";

import { refresh } from "next/cache";
import { parseBackupMinutes } from "@/lib/backup-minutes";
import { serverPost } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export interface BackupState {
  error?: string;
  saved?: number;
}

/** Save how long a rep has to call before the backup gets the lead. Applies to Hot leads from now on. */
export async function saveBackupMinutes(_prev: BackupState, form: FormData): Promise<BackupState> {
  await requireSession();
  const escalationMinutes = parseBackupMinutes(form.get("minutes"));
  if (escalationMinutes == null) return { error: "Pick a time from 1 to 120 minutes." };

  let res;
  try {
    res = await serverPost("/api/workspace", { escalationMinutes }, "PATCH");
  } catch {
    return { error: "Can't reach the Chhaano API right now." };
  }
  if (res.status !== 200) return { error: "Couldn't save. Try again." };
  refresh(); // the routing steps on this page show the minutes
  return { saved: escalationMinutes };
}
