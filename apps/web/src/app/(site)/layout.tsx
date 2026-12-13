import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./landing.css";

// Own root layout: the landing CSS styles html/body directly, so it must not share a document with /intake.
const display = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const sans = Geist({ variable: "--font-geist", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Chhaano: WhatsApp sales agent for real estate",
  description:
    "chhaano chats with every lead in Hinglish on WhatsApp, merges duplicates, parks junk and scores the rest. Your rep calls the 15 who are ready.",
};

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
