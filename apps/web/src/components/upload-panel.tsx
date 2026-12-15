"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { ApiError, apiFetch, type UploadSummary } from "@/lib/api";

const REJECT_TEXT: Record<string, string> = {
  invalid_phone: "not a valid mobile number",
  empty: "no phone number",
};

/** The numbers of the newest stored upload, shown until a new upload replaces them. */
export interface LastUpload {
  file: string;
  at: string;
  rows?: number;
  created?: number;
  merged?: number;
  junk?: number;
}

/** Drop strip + "Last upload" cells (B). The cells show this session's upload, else the newest stored one. */
export function UploadPanel({ last }: { last: LastUpload | null }) {
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [consent, setConsent] = useState(false);
  const router = useRouter();
  const [loggedOut, setLoggedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<UploadSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!/\.(csv|xlsx)$/i.test(f.name)) {
      setError("Only .csv and .xlsx files work. Save older .xls files as .xlsx first.");
      return;
    }
    setError(null);
    setFile(f);
  };

  const upload = async () => {
    if (!file) {
      setError("Choose a .csv or .xlsx file first.");
      return;
    }
    setBusy(true);
    setError(null);
    setLoggedOut(false);
    const body = new FormData();
    body.append("file", file);
    if (consent) {
      body.append("consent", "yes");
      body.append("consentSource", `upload:${file.name}`);
    }
    try {
      // Same-origin route: the login cookie goes along, and the server adds the API secret.
      const res = await apiFetch<UploadSummary>("/api/admin/upload", { method: "POST", body }, "");
      setSummary(res);
      router.refresh(); // reload Past uploads below
      toast.success(`List uploaded: ${plural(res.uniquePhones, "lead", "leads")}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setLoggedOut(true);
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const shown: LastUpload | null = summary
    ? { file: summary.file, at: "just now", rows: summary.rows, created: summary.created, merged: summary.merged, junk: summary.junk }
    : last;
  const cells: [string, number | undefined][] = [
    ["Rows", shown?.rows],
    ["New leads", shown?.created],
    ["Merged", shown?.merged],
    ["Junk", shown?.junk],
  ];

  return (
    <>
      <section className="dash-c dash-in" aria-label="Upload a list">
        <div className="flex flex-wrap items-stretch gap-3 p-3">
          <label
            htmlFor={fileId}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files[0]);
            }}
            className={`flex min-h-16 min-w-[260px] flex-1 cursor-pointer items-center gap-3 rounded-[10px] border border-dashed px-4 py-3 transition-colors ${
              dragging ? "border-ink bg-chip" : "border-white/20 hover:border-white/40"
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" className="flex-none text-soft">
              <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
            </svg>
            {file ? (
              <span className="min-w-0">
                <span className="block truncate font-medium">{file.name}</span>
                <span className="block text-[12.5px] text-faint">{(file.size / 1024).toFixed(0)} KB · click to choose another</span>
              </span>
            ) : (
              <span className="min-w-0">
                <span className="block font-medium">Drop a .xlsx or .csv file, or click to choose</span>
                <span className="block text-[12.5px] text-faint">Needs a phone or mobile column. Up to 2,000 rows.</span>
              </span>
            )}
            <input
              id={fileId}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </label>

          <label className="flex max-w-[340px] cursor-pointer items-start gap-2.5 rounded-[10px] border border-line px-3.5 py-3 text-[13px]">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 flex-none accent-[#9fe0b8]" />
            <span className="leading-snug">
              Everyone in this file agreed to WhatsApp messages
              <span className="mt-0.5 block text-[12px] text-faint">Leave off for bought portal lists. A &ldquo;consent: yes&rdquo; column still counts.</span>
            </span>
          </label>

          <button type="button" onClick={upload} disabled={busy} className="dash-btn dash-btn-pri self-center">
            {busy ? "Uploading…" : "Upload list"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="border-t border-line px-4 py-2.5 text-[13px] dash-err">
            {error}{" "}
            {loggedOut ? (
              <Link href="/login?next=/dashboard/uploads" className="underline underline-offset-4">
                Log in
              </Link>
            ) : null}
          </p>
        ) : null}
      </section>

      <section className="dash-c" aria-labelledby="last-t" aria-live="polite">
        <div className="dash-c-h">
          <h2 id="last-t" className="dash-h2">
            Last upload
          </h2>
          <span className="dash-note">{shown ? `${shown.file} · ${shown.at}` : "Nothing uploaded yet"}</span>
        </div>
        <div className="dash-kpis">
          {cells.map(([label, n]) => (
            <div key={label} className="dash-kpi">
              <p className="dash-label">{label}</p>
              <b className={label === "Junk" && n ? "dash-err" : undefined}>{n == null ? "–" : n.toLocaleString("en-IN")}</b>
            </div>
          ))}
        </div>
        {summary ? <UploadNotes summary={summary} /> : null}
      </section>
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

function UploadNotes({ summary }: { summary: UploadSummary }) {
  const held = summary.uniquePhones - summary.junk - summary.kippsQueued;
  return (
    <div className="border-t border-line px-4 py-3 text-[13px] text-soft">
      <p>
        {plural(summary.uniquePhones, "different person", "different people")} after merging
        {summary.duplicatesInFile ? ` ${plural(summary.duplicatesInFile, "repeat row", "repeat rows")} inside the file` : " repeats"}.{" "}
        {plural(summary.kippsQueued, "lead", "leads")} queued for the WhatsApp agent
        {held > 0 ? `, ${plural(held, "lead", "leads")} held back for missing WhatsApp opt-in` : ""}.
        {summary.fileStored ? " Original file saved privately." : " Original file not saved (storage is off)."}
      </p>
      {summary.rejected.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer font-medium text-ink">{plural(summary.rejected.length, "row", "rows")} skipped</summary>
          <ul className="mt-1.5 grid gap-0.5">
            {summary.rejected.slice(0, 20).map((r) => (
              <li key={r.row}>
                Row {r.row}: {REJECT_TEXT[r.reason] ?? r.reason}
              </li>
            ))}
            {summary.rejected.length > 20 ? <li>and {summary.rejected.length - 20} more</li> : null}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
