import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";

// The dark "fractal glass" screens (log in, sign up, dashboard) share the home page's type:
// Geist, Geist Mono and Instrument Serif italic. The rest of the app keeps IBM Plex.
const sans = Geist({ variable: "--font-auth-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-auth-mono", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-auth-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

/** Put on the screen's root element: defines --font-auth-sans, --font-auth-mono and --font-auth-serif. */
export const glassFonts = `${sans.variable} ${mono.variable} ${serif.variable}`;
