import type { Metadata } from "next";
import { Suspense } from "react";
import { UploadPanel } from "@/components/upload-panel";
import type { StoredFileView } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Uploads | Chhaano" };

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const nf = new Intl.NumberFormat("en-IN");

export default function UploadsPage() {
  return (
    <main className="dash-page">
      <div className="dash-head dash-in">
        <div>
          <p className="dash-kicker">Excel or CSV · 99acres, MagicBricks, broker sheets</p>
          <h1 className="dash-h1">
            Upload a <em>list</em>
          </h1>
        </div>
      </div>

      <section className="dash-panel" aria-label="Upload">
        <p className="max-w-[62ch] text-[15px] leading-relaxed text-soft">
          Drop the export from a portal or your own sheet. Repeat numbers inside the file, and numbers you already have, are merged into one lead.
        </p>
        <UploadPanel />
      </section>

      <section className="dash-panel !px-0 !pb-2" aria-labelledby="past-t">
        <h2 id="past-t" className="px-6 text-xl font-medium tracking-tight">
          Past uploads
        </h2>
        <Suspense fallback={<p className="px-6 pt-4 text-faint">Loading uploads…</p>}>
          <PastUploads />
        </Suspense>
      </section>
    </main>
  );
}

async function PastUploads() {
  await requireSession();
  let files: StoredFileView[] = [];
  try {
    ({ files } = await serverApi<{ files: StoredFileView[] }>("/api/files?purpose=lead_upload&limit=30"));
  } catch {
    return <p className="px-6 pt-4 text-stop">Can&apos;t reach the Chhaano API right now.</p>;
  }
  if (files.length === 0) return <p className="px-6 pt-4 text-soft">No uploads yet. Your first list will show up here.</p>;

  const num = (n: number | undefined) => (n == null ? "–" : nf.format(n));
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-[15px]">
        <thead className="text-xs uppercase tracking-[0.08em] text-soft">
          <tr className="border-b border-line">
            <th className="px-6 py-3 font-normal">File</th>
            <th className="py-3 pr-4 text-right font-normal">Rows</th>
            <th className="py-3 pr-4 text-right font-normal">New</th>
            <th className="py-3 pr-4 text-right font-normal">Merged</th>
            <th className="py-3 pr-4 text-right font-normal">Junk</th>
            <th className="py-3 pr-4 font-normal">Original kept</th>
            <th className="py-3 pr-6 font-normal">When</th>
          </tr>
        </thead>
        <tbody>
          {files.map((f) => (
            <tr key={f.id} className="border-b border-line last:border-0">
              <td className="px-6 py-3 font-medium">{f.fileName}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{num(f.meta?.rows)}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{num(f.meta?.created)}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{num(f.meta?.merged)}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{num(f.meta?.junk)}</td>
              <td className="py-3 pr-4 text-sm">{f.stored ? "Yes, private" : <span className="text-stop">Not stored</span>}</td>
              <td className="py-3 pr-6 text-sm whitespace-nowrap text-soft">{when.format(new Date(f.createdAt))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
