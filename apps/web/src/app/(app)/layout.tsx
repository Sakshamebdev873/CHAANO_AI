import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Instrument_Serif } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Toaster } from "sonner";
import { NavLinks, NavLinksStatic } from "@/components/nav-links";
import "./globals.css";

const display = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400" });
const sans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Chhaano",
  description: "Sort 500 property leads down to the buyers worth a call.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} antialiased`}>
      <body className="min-h-dvh">
        <header className="border-b border-line">
          <div className="mx-auto flex max-w-6xl items-baseline justify-between px-5 py-4 sm:px-8">
            {/* "/" has its own root layout; Link falls back to a full page load there. */}
            <Link href="/" className="font-display text-2xl leading-none">
              Chhaano
            </Link>
            <Suspense fallback={<NavLinksStatic />}>
              <NavLinks />
            </Suspense>
          </div>
        </header>
        {children}
        <Toaster position="bottom-center" toastOptions={{ className: "font-sans" }} />
      </body>
    </html>
  );
}
