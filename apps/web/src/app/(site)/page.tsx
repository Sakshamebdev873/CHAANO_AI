import Link from "next/link";
import type { CSSProperties } from "react";
import { FractalGlass } from "@/components/fractal-glass";
import { Sieve3D } from "./sieve-3d";

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

// The last four words of the headline are set in the italic serif.
const HEADLINE = "Your agent qualifies 500 leads. Your rep calls the 15 who are ready.".split(" ");
const SERIF_FROM = HEADLINE.length - 4;

const NAV = [
  ["01", "How it works", "#steps"],
  ["02", "Agent", "#jobs"],
  ["03", "Rep card", "#card"],
  ["04", "Numbers", "#numbers"],
] as const;

const STEPS = [
  ["Lead comes in", "From a web form or the Excel sheet you already keep."],
  ["Clean + dedupe", "Phone numbers normalised. One phone, one contact; repeat enquiries raise the count."],
  ["Kipps Contacts", "Saved with budget, BHK, source and stage as custom fields."],
  ["WhatsApp agent", "An approved Hinglish opener with reply buttons, then six to eight short turns."],
  ["Score + route", "Hot, Warm, Cold or Junk, written back to the contact."],
] as const;

const JOBS = [
  ["Talks like your best telecaller", "Short Hinglish turns with tap-to-answer buttons. It asks what a good rep asks, and stops when the lead wants a person."],
  ["Calls when the chat goes quiet", "No reply within the hour? A voice agent calls in Hindi or Hinglish."],
  ["Merges duplicates", "Same buyer from the form and the sheet becomes one contact."],
  ["Escalates if the rep is busy", "No “Call kar liya” tap in 15 minutes, the card goes to a backup rep."],
  ["Knows the project", "Price, carpet area, possession and RERA come from your brochure. Anything else, or a buyer who wants to bargain, goes to a person."],
  ["Logs everything", "Every lead, score, message, call and rep action lands on the lead's timeline in the dashboard; Kipps keeps the full chat."],
  ["Decides with rules you can read", "The model extracts; fixed rules decide. Junk first, then a booked visit, then a score of 76 or more and a timeline under three months."],
] as const;

const NUMBERS = [
  { big: "2–3", unit: "%", text: "of leads are genuinely interested", source: "Field estimate, real-estate sales professional" },
  {
    big: "8",
    unit: "×",
    text: "better odds when the first reply comes within 5 minutes",
    source: "Realatic",
    href: "https://realatic.com/blog/real-estate-lead-conversion-benchmarks-india-2026/",
  },
  {
    big: "4–9",
    text: "brokers call the same buyer within 30 minutes of a portal form",
    source: "Optimized Growth",
    href: "https://optimizedgrowth.com/real-estate-marketing/blog/exclusive-vs-non-exclusive-real-estate-leads/",
  },
  {
    big: "12–18",
    text: "months from first enquiry to booking",
    source: "Sell.Do",
    href: "https://www.sell.do/blog/sources-for-lead-generation-for-real-estate-agents-methods-and-ideas",
  },
];

const Arrow = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export default function Home() {
  return (
    <>
      <section className="hero" id="top">
        <FractalGlass intensity={0.9} />
        <header className="nav">
          <div className="wrap nav-in">
            <Link href="/" className="logo">
              Chhaano
            </Link>
            <nav aria-label="Main" className="ix-row">
              {NAV.map(([n, label, href]) => (
                <a className="ix" href={href} key={href}>
                  <span>{n}</span>
                  {label}
                </a>
              ))}
            </nav>
            <div className="nav-cta">
              <Link href="/login" className="nav-login">
                Log in
              </Link>
              <a className="glass pill" href="#pilot">
                Request a pilot
              </a>
            </div>
          </div>
        </header>

        <main className="wrap hero-body">
          <div className="hero-copy">
            <p className="eyebrow in">AI pre-sales for real estate</p>
            <h1>
              {HEADLINE.map((word, i) => (
                <span key={i}>
                  <span className="w">
                    <span style={delay(120 + i * 70)}>{i >= SERIF_FROM ? <em>{word}</em> : word}</span>
                  </span>{" "}
                </span>
              ))}
            </h1>
            <p className="lede in" style={delay(700)}>
              chhaano chats with every lead in Hinglish on WhatsApp, merges duplicates, parks junk and scores the rest. Hot buyers
              reach your rep&apos;s phone in seconds, with a card that says why.
            </p>
            <div className="ctas in" style={delay(850)}>
              <a className="btn btn-solid" href="#pilot">
                Request a pilot <Arrow />
              </a>
              <a className="glass pill pill-lg" href="#steps">
                See the workflow
              </a>
            </div>
          </div>

          <Sieve3D />
        </main>
      </section>

      <section className="band" id="steps" aria-labelledby="steps-h">
        <div className="wrap">
          <p className="eyebrow">How it works</p>
          <h2 className="h2" id="steps-h">
            Five steps between a form fill and <em>a phone call.</em>
          </h2>
          <div className="track">
            <div className="rail" aria-hidden="true">
              <span />
            </div>
            <ol className="steps">
              {STEPS.map(([name, text], i) => (
                <li key={name}>
                  <span className="dot" aria-hidden="true" style={{ animationDelay: `${i * 2}s` }} />
                  <p className="num">0{i + 1}</p>
                  <p className="step-name">{name}</p>
                  <p className="step-text">{text}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className="tiers">
            <span className="t-hot">Hot 76+</span>
            <span className="t-warm">Warm 25–75</span>
            <span className="t-cold">Cold 0–24</span>
            <span className="t-junk">Junk, parked</span>
          </div>

          <div className="card-row" id="card">
            <div>
              <p className="eyebrow">Rep card</p>
              <h3 className="card-h">
                Hot buyers reach your rep&apos;s phone in seconds, <em>with a card that says why.</em>
              </h3>
              <p className="note">Sample lead. The name and number are made up.</p>
            </div>
            <div className="rep glass">
              <div className="rep-top">
                <span>chhaano alerts</span>
                <span>now</span>
              </div>
              <p className="rep-name">
                Priya · <em>hot</em>
              </p>
              <dl>
                <dt>Budget</dt>
                <dd>₹1–1.5 Cr · 3BHK</dd>
                <dt>Moving</dt>
                <dd>In 0–3 months</dd>
                <dt>Loan</dt>
                <dd>Pre-approved</dd>
                <dt>Decides</dt>
                <dd>With spouse</dd>
                <dt>Visit</dt>
                <dd>Sat, 11:00 · confirmed</dd>
              </dl>
              <div className="rep-actions" aria-hidden="true">
                <span className="rep-call">Call Priya</span>
                <span className="rep-done">Call kar liya</span>
              </div>
              <p className="rep-foot">No tap in 15 minutes and this card goes to the backup rep.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="band light" id="jobs" aria-labelledby="jobs-h">
        <div className="wrap">
          <div className="jobs-head">
            <h2 className="h2" id="jobs-h">
              It does the dull part of pre-sales, <em>on every lead, at any hour.</em>
            </h2>
            <p className="lede">
              Seven jobs a pre-sales telecaller does by hand today. Kipps.AI runs the chats, calls and contacts; our API keeps the score and the timers, so your
              team has nothing new to log in to.
            </p>
          </div>
          <div className="jobs">
            {JOBS.map(([title, text], i) => (
              <article className="job" key={title}>
                <p className="num">0{i + 1}</p>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
            <article className="job job-end">
              <p className="num">Every Hot</p>
              <p className="job-big">
                has a reason <em>you can point to.</em>
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="band numbers" id="numbers" aria-labelledby="numbers-h">
        <div className="wrap">
          <p className="eyebrow">Numbers</p>
          <h2 className="h2" id="numbers-h">
            Speed and sorting decide <em>who gets the booking.</em>
          </h2>
          <p className="lede" style={{ marginTop: 20 }}>
            Most paid leads never get a real conversation, and the ones that do go to whoever replies first.
          </p>
          <div className="stats">
            {NUMBERS.map((n) => (
              <div className="stat" key={n.text}>
                <p className="stat-big">
                  {n.big}
                  {n.unit === "×" ? <em>{n.unit}</em> : n.unit ? <span>{n.unit}</span> : null}
                </p>
                <p className="stat-text">{n.text}</p>
                <p className="stat-src">
                  {n.href ? (
                    <>
                      Vendor claim,{" "}
                      <a href={n.href} target="_blank" rel="noopener">
                        {n.source}
                      </a>
                    </>
                  ) : (
                    n.source
                  )}
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="marquee" aria-hidden="true">
          <div>
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i}>
                500 leads in → <em>15 buyers out</em>
                <b>·</b>
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="pilot" id="pilot" aria-labelledby="pilot-h">
        <FractalGlass intensity={0.75} phase={40} />
        <div className="wrap pilot-body">
          <h2 id="pilot-h">
            Send us your next <em>500 leads.</em>
          </h2>
          <p className="pilot-sub">
            We&apos;re setting up a few brokers and channel partners for the pilot. Bring the Excel sheet; we&apos;ll show you your 15.
          </p>
          <form className="pilot-form glass" action="/signup">
            <label className="sr" htmlFor="pilot-email">
              Work email
            </label>
            <input id="pilot-email" name="email" type="email" autoComplete="email" placeholder="Work email" />
            <button className="btn btn-solid" type="submit">
              Request a pilot
            </button>
          </form>
          <footer className="foot">
            <span>Chhaano · AI pre-sales for real estate</span>
            <span>Runs on Kipps.AI, with an Express API for the rules.</span>
            <span>Kipps.AI Agentic AI Hackathon, Season 2 · Sales track</span>
          </footer>
        </div>
      </section>
    </>
  );
}
