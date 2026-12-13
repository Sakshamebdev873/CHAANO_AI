"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { apiFetch, type UploadSummary } from "@/lib/api";
import { inputClass } from "./field";

const KEY_STORAGE = "chhaano.dashboardKey";
const noopSubscribe = () => () => {};
const readStoredKey = () => sessionStorage.getItem(KEY_STORAGE) ?? "";

const REJECT_TEXT: Record<string, string> = {
  invalid_phone: "not a valid mobile number",
  empty: "no phone number",
};

export function UploadPanel() {
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [consent, setConsent] = useState(false);
  const storedKey = useSyncExternalStore(noopSubscribe, readStoredKey, () => "");
  const [typedKey, setDashboardKey] = useState<string | null>(null);
  const dashboardKey = typedKey ?? storedKey;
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
    sessionStorage.setItem(KEY_STORAGE, dashboardKey);
    const body = new FormData();
    body.append("file", file);
    if (consent) {
      body.append("consent", "yes");
      body.append("consentSource", `upload:${file.name}`);
    }
    try {
      const res = await apiFetch<UploadSummary>("/api/leads/upload", {
        method: "POST",
        headers: dashboardKey ? { "X-Dashboard-Key": dashboardKey } : {},
        body,
      });
      setSummary(res);
      toast.success(`List uploaded: ${plural(res.uniquePhones, "lead", "leads")}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-16">
      <div>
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
          className={`flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors ${
            dragging ? "border-ink bg-chip" : "border-ink/25 hover:border-ink/50"
          }`}
        >
          {file ? (
            <>
              <span className="font-medium">{file.name}</span>
              <span className="mt-1 text-sm text-soft">{(file.size / 1024).toFixed(0)} KB. Click to choose another file.</span>
            </>
          ) : (
            <>
              <span className="font-medium">Drop a .xlsx or .csv file here, or click to choose one</span>
              <span className="mt-1 text-sm text-soft">Needs a phone or mobile column. Up to 2,000 rows.</span>
            </>
          )}
          <input
            id={fileId}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>

        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-lg bg-chip p-4">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-ink" />
          <span className="leading-snug">
            Everyone in this file agreed to get WhatsApp messages
            <span className="mt-1 block text-sm text-soft">
              Leave this off for bought portal lists. Rows with a &ldquo;consent: yes&rdquo; column still count.
            </span>
          </span>
        </label>

        <div className="mt-5 flex flex-wrap items-end gap-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="dashboardKey" className="text-sm font-medium">
              Dashboard password
            </label>
            <input
              id="dashboardKey"
              type="password"
              autoComplete="current-password"
              value={dashboardKey}
              onChange={(e) => setDashboardKey(e.target.value)}
              className={inputClass}
            />
          </div>
          <button
            type="button"
            onClick={upload}
            disabled={busy}
            className="rounded-full bg-ink px-7 py-3 font-medium text-paper transition-opacity hover:opacity-85 disabled:opacity-50"
          >
            {busy ? "Uploading…" : "Upload list"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-4 text-stop">
            {error}
          </p>
        ) : null}
      </div>

      <aside className="lg:border-l lg:border-line lg:pl-12" aria-live="polite">
        {summary ? <UploadFunnel summary={summary} /> : <p className="text-sm text-faint">The upload result shows here: how many rows came in and how many are left after each check.</p>}
      </aside>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

function UploadFunnel({ summary }: { summary: UploadSummary }) {
  const valid = summary.rows - summary.rejected.length;
  const notJunk = summary.uniquePhones - summary.junk;
  const stages = [
    { n: summary.rows, label: "rows in the file" },
    { n: valid, label: "with a valid mobile number" },
    { n: summary.uniquePhones, label: "different people after merging repeats" },
    { n: notJunk, label: "not junk" },
    { n: summary.kippsQueued, label: "queued for the WhatsApp agent" },
  ];
  const max = Math.max(summary.rows, 1);

  return (
    <div>
      <h3 className="text-sm font-medium text-soft">{summary.file}</h3>
      <ol className="mt-5 space-y-4">
        {stages.map((s, i) => (
          <li key={s.label} className="step-reveal" style={{ animationDelay: `${i * 110}ms` }}>
            <div className="flex items-baseline gap-3">
              <span className="font-display text-3xl leading-none tabular-nums">{s.n.toLocaleString("en-IN")}</span>
              <span className="text-soft">{s.label}</span>
            </div>
            <div className="mt-2 h-1 rounded-full bg-chip">
              <div className="h-1 rounded-full bg-ink" style={{ width: `${(s.n / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm leading-relaxed text-soft">
        {summary.created} new, {summary.merged} merged with leads you already had
        {summary.duplicatesInFile ? `, ${plural(summary.duplicatesInFile, "repeat row", "repeat rows")} inside the file` : ""}.
        {summary.uniquePhones - summary.junk - summary.kippsQueued > 0
          ? ` ${plural(summary.uniquePhones - summary.junk - summary.kippsQueued, "lead", "leads")} held back for missing WhatsApp opt-in.`
          : ""}
      </p>
      {summary.rejected.length ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium">{plural(summary.rejected.length, "row", "rows")} skipped</summary>
          <ul className="mt-2 space-y-1 text-soft">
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
