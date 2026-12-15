import type { Metadata } from "next";
import { Suspense } from "react";
import { type LastUpload, UploadPanel } from "@/components/upload-panel";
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
          <h1 className="dash-h1">Uploads</h1>
          <p className="dash-sub">Excel or CSV from 99acres, MagicBricks or your own sheet. Repeat numbers are merged into one lead.</p>
        </div>
      </div>
      <Suspense fallback={<p className="text-faint">Loading uploads…</p>}>
        <Uploads />
      </Suspense>
    </main>
  );
}

async function Uploads() {
  await requireSession();
  let files: StoredFileView[] | null = null;
  try {
    ({ files } = await serverApi<{ files: StoredFileView[] }>("/api/files?purpose=lead_upload&limit=30"));
  } catch {
    files = null;
  }
  const newest = files?.[0];
  const last: LastUpload | null = newest
    ? { file: newest.fileName, at: when.format(new Date(newest.createdAt)), rows: newest.meta?.rows, created: newest.meta?.created, merged: newest.meta?.merged, junk: newest.meta?.junk }
    : null;
  const num = (n: number | undefined) => (n == null ? "–" : nf.format(n));

  return (
    <>
      <UploadPanel last={last} />

      <section className="dash-c" aria-labelledby="past-t">
        <div className="dash-c-h">
          <h2 id="past-t" className="dash-h2">
            Past uploads
          </h2>
          <span className="dash-note">Originals are kept private; downloads use a short-lived link</span>
        </div>
        {files == null ? (
          <p className="dash-empty dash-err">Can&apos;t reach the Chhaano API right now.</p>
        ) : files.length === 0 ? (
          <p className="dash-empty">No uploads yet. Your first list will show up here.</p>
        ) : (
          <div className="dash-scroll">
            <table className="dash-tb min-w-[820px]">
              <thead>
                <tr>
                  <th>File</th>
                  <th className="r">Rows</th>
                  <th className="r">New</th>
                  <th className="r">Merged</th>
                  <th className="r">Junk</th>
                  <th>Uploaded</th>
                  <th className="r">
                    <span className="sr-only">Download</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id}>
                    <td className="font-medium">{f.fileName}</td>
                    <td className="r">{num(f.meta?.rows)}</td>
                    <td className="r">{num(f.meta?.created)}</td>
                    <td className="r">{num(f.meta?.merged)}</td>
                    <td className="r">{num(f.meta?.junk)}</td>
                    <td className="nw soft">{when.format(new Date(f.createdAt))}</td>
                    <td className="r">
                      {f.stored ? (
                        <a href={`/api/admin/files/${encodeURIComponent(f.id)}/download`} className="dash-btn dash-btn-sm">
                          Download
                        </a>
                      ) : (
                        <span className="text-[12.5px] dash-err">Not stored</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
