import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { UploadPanel } from "@/components/upload-panel";
import { getSessionUser } from "@/lib/session";
import { logout } from "../(auth)/actions";
import { RecentLeads } from "./recent-leads";

export const metadata: Metadata = { title: "Dashboard | Chhaano" };

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pt-12 sm:pt-16">
        <h1 className="font-display text-5xl leading-[1.05] sm:text-6xl">Dashboard</h1>
        <div className="flex items-center gap-4">
          {/* Reads the session cookie, so it streams in behind a boundary. */}
          <Suspense fallback={null}>
            <SignedInAs />
          </Suspense>
          <form action={logout}>
            <button type="submit" className="rounded-full border border-line px-5 py-2 text-sm font-medium hover:border-ink">
              Log out
            </button>
          </form>
        </div>
      </div>

      <section className="mt-12">
        <h2 className="font-display text-4xl leading-tight">Upload a broker&apos;s list</h2>
        <p className="mt-3 max-w-[60ch] leading-relaxed text-soft">
          Drop the Excel or CSV export from 99acres, MagicBricks or your own sheet. Repeat numbers inside the file and
          numbers you already have are merged into one lead.
        </p>
        <UploadPanel />
      </section>

      <section className="mt-20 border-t border-line pt-12">
        <h2 className="font-display text-4xl leading-tight">Latest leads</h2>
        <p className="mt-3 max-w-[60ch] leading-relaxed text-soft">
          The 25 newest leads. Single leads come from the{" "}
          <Link href="/intake" className="underline underline-offset-4">
            intake form
          </Link>
          .
        </p>
        <Suspense fallback={<p className="mt-8 text-faint">Loading leads…</p>}>
          <RecentLeads />
        </Suspense>
      </section>
    </main>
  );
}

async function SignedInAs() {
  const user = await getSessionUser();
  return user ? <span className="text-sm text-soft">Logged in as {user.name}</span> : null;
}
