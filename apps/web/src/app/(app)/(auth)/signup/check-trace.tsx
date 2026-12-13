"use client";

import { type CSSProperties, useEffect, useState } from "react";

const CHECKS = [
  ["Phone number", "A real Indian mobile, cleaned to +91 format."],
  ["Duplicate check", "New lead. Repeat enquiries merge into one."],
  ["Junk check", "Looks like a real buyer's number."],
  ["WhatsApp agent", "Saved to Kipps Contacts. The agent opens the chat next."],
] as const;

/** Sign up's picture: one sample lead passing the four checks, one per beat, then starting over. */
export function CheckTrace() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    // Reduced motion: show every check passed once, and hold.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = setTimeout(() => setStep(CHECKS.length), 0);
      return () => clearTimeout(id);
    }
    const id = setInterval(() => setStep((s) => (s + 1) % 7), 1100);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="auth-trace auth-glass auth-in" style={{ "--d": "200ms" } as CSSProperties} aria-hidden="true">
      <div className="auth-trace-head">
        <span>+91 98123 45678</span>
        <span>
          <i />
          {step >= CHECKS.length ? "Ready to chat" : "Checking"}
        </span>
      </div>
      <ol>
        {CHECKS.map(([name, detail], i) => {
          const on = i < step;
          return (
            <li key={name} className={`${on ? "on" : ""} ${i === step - 1 ? "now" : ""}`}>
              <i />
              <div>
                <p>{name}</p>
                {on ? <p>{detail}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
