import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { FractalGlass } from "@/components/fractal-glass";
import { glassFonts } from "@/components/glass-fonts";
import "./auth.css";

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/**
 * Shared frame for /login and /signup on the fractal glass background: the story on the left (aside),
 * the form in a glass card on the right, and the way to the other screen.
 */
export function AuthShell({
  kicker,
  title,
  intro,
  aside,
  children,
  switchText,
  switchHref,
  switchLabel,
}: {
  kicker: string;
  title: string;
  intro: string;
  aside: ReactNode;
  children: ReactNode;
  switchText: string;
  switchHref: string;
  switchLabel: string;
}) {
  return (
    <div className={`auth ${glassFonts}`}>
      <FractalGlass intensity={0.9} />
      <div className="auth-vignette" aria-hidden="true" />
      <header className="auth-top">
        {/* "/" has its own root layout; Link falls back to a full page load there. */}
        <Link href="/" className="auth-logo">
          Chhaano
        </Link>
        <Link href="/" className="auth-home">
          Home
        </Link>
      </header>
      <main className="auth-main">
        <section className="auth-aside">{aside}</section>
        <section className="auth-card auth-glass auth-in" style={delay(140)}>
          <p className="auth-kicker">{kicker}</p>
          <h1>{title}</h1>
          <p className="auth-intro">{intro}</p>
          {children}
          <p className="auth-switch">
            {switchText} <Link href={switchHref}>{switchLabel}</Link>
          </p>
        </section>
      </main>
    </div>
  );
}

/** The left-hand headline: a mono kicker over a large line that ends in the serif italic. */
export function AsideTitle({ kicker, plain, accent }: { kicker: string; plain: string; accent: string }) {
  return (
    <>
      <p className="auth-kicker auth-in">{kicker}</p>
      <p className="auth-big auth-in" style={delay(80)}>
        {plain} <em>{accent}</em>
      </p>
    </>
  );
}

// Thirty leads fall onto the mesh; every seventh one passes through to the tray.
const RAIN = Array.from({ length: 30 }, (_, i) => {
  const passes = i % 7 === 3;
  const size = passes ? 9 : 5 + (i % 3);
  return {
    left: `${((i * 37) % 97) + 1}%`,
    width: size,
    height: size,
    background: passes ? "#fff" : "rgba(255,255,255,.5)",
    boxShadow: passes ? "0 0 12px rgba(255,255,255,.9)" : "none",
    animationName: passes ? "auth-pass" : "auth-catch",
    animationDuration: `${(3 + (i % 5) * 0.35).toFixed(2)}s`,
    animationDelay: `${((i * 0.29) % 3.4).toFixed(2)}s`,
  } satisfies CSSProperties;
});

/** Log in's picture: 500 leads in, caught by the checks, 15 worth a call. */
export function SieveDemo() {
  return (
    <div className="auth-sieve auth-glass auth-in" style={delay(200)} aria-hidden="true">
      <div>
        <span className="auth-sieve-top">500 leads in</span>
        <div className="auth-sieve-rain">
          {RAIN.map((style, i) => (
            <span key={i} style={style} />
          ))}
        </div>
        <div className="auth-sieve-mesh" />
        <span className="auth-sieve-rule">number · duplicate · junk · WhatsApp</span>
        <div className="auth-sieve-tray">
          {Array.from({ length: 15 }, (_, i) => (
            <i key={i} style={{ animationDelay: `${(i * 0.2).toFixed(2)}s` }} />
          ))}
          <span>15 worth a call</span>
        </div>
      </div>
    </div>
  );
}

export function AuthField({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>
        {label}
        {hint ? <span> {hint}</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="auth-field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="auth-alert">
      {message}
    </p>
  );
}

export function SubmitButton({ pending, idle, busy }: { pending: boolean; idle: string; busy: string }) {
  return (
    <button type="submit" disabled={pending} className="auth-submit">
      {pending ? busy : idle}
      {pending ? null : (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      )}
    </button>
  );
}
