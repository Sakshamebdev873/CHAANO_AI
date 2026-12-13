import { formatPhone, type LeadSaved } from "@/lib/api";

type State = "pass" | "stop" | "hold" | "idle";

interface Step {
  name: string;
  state: State;
  detail: string;
}

const JUNK_TEXT: Record<string, string> = {
  fake_number: "Fake-looking number (repeated or sequential digits). Marked junk.",
  not_mobile: "A landline. WhatsApp needs a mobile, so it's marked junk.",
  test_entry: "Name looks like a test entry. Marked junk.",
};

const KIPPS_TEXT: Record<LeadSaved["kipps"], { state: State; text: string }> = {
  synced: { state: "pass", text: "Saved to Kipps Contacts. The WhatsApp agent opens the chat next." },
  "skipped:no_consent": { state: "hold", text: "Held. There's no WhatsApp opt-in, so no message is sent." },
  "skipped:junk": { state: "stop", text: "Not sent. Junk leads don't spend Kipps credits." },
  "skipped:not_configured": { state: "hold", text: "Saved here only. Kipps isn't connected yet." },
  "skipped:missing": { state: "stop", text: "The lead disappeared before it could be sent." },
  failed: { state: "stop", text: "Kipps didn't accept it. The lead is saved here and can be resent." },
};

export const STEP_NAMES = ["Phone number", "Duplicate check", "Junk check", "WhatsApp agent"] as const;

function stepsFor(result: LeadSaved): Step[] {
  const kipps = KIPPS_TEXT[result.kipps];
  return [
    { name: STEP_NAMES[0], state: "pass", detail: formatPhone(result.phone) },
    {
      name: STEP_NAMES[1],
      state: "pass",
      detail: result.created
        ? "New lead."
        : `Already in your list. Enquiry number ${result.enquiryCount}, merged into the same lead.`,
    },
    result.junkReason
      ? { name: STEP_NAMES[2], state: "stop", detail: JUNK_TEXT[result.junkReason] ?? `Marked junk (${result.junkReason}).` }
      : { name: STEP_NAMES[2], state: "pass", detail: "Looks like a real buyer's number." },
    { name: STEP_NAMES[3], state: kipps.state, detail: kipps.text },
  ];
}

function Marker({ state }: { state: State }) {
  const base = "relative z-10 mt-1 size-3.5 shrink-0 rounded-full border-2";
  if (state === "pass") return <span className={`${base} border-ink bg-ink`} aria-hidden />;
  if (state === "stop") return <span className={`${base} border-stop bg-paper`} aria-hidden />;
  if (state === "hold") return <span className={`${base} border-ink bg-[linear-gradient(90deg,var(--color-ink)_50%,var(--color-paper)_50%)]`} aria-hidden />;
  return <span className={`${base} border-line bg-paper`} aria-hidden />;
}

const STATE_LABEL: Record<State, string> = { pass: "passed", stop: "stopped", hold: "on hold", idle: "waiting" };

export function SieveTrace({ result }: { result: LeadSaved | null }) {
  const steps: Step[] = result
    ? stepsFor(result)
    : STEP_NAMES.map((name) => ({ name, state: "idle" as const, detail: "" }));

  return (
    <div aria-live="polite">
      <h2 className="text-sm font-medium text-soft">{result ? "What happened to this lead" : "What every lead goes through"}</h2>
      <ol key={result?.leadId ?? "idle"} className="relative mt-5">
        <span aria-hidden className="absolute top-2 bottom-2 left-[6px] w-px bg-line" />
        {steps.map((step, i) => (
          <li
            key={step.name}
            className={`relative flex gap-4 pb-7 last:pb-0 ${result ? "step-reveal" : ""}`}
            style={result ? { animationDelay: `${i * 140}ms` } : undefined}
          >
            <Marker state={step.state} />
            <div className="min-w-0">
              <p className={`font-medium ${step.state === "idle" ? "text-faint" : ""}`}>
                {step.name}
                <span className="sr-only">: {STATE_LABEL[step.state]}</span>
              </p>
              {step.detail ? (
                <p className={`mt-1 leading-snug ${i === 0 ? "font-mono text-[15px]" : "text-soft"} ${step.state === "stop" ? "text-stop" : ""}`}>
                  {step.detail}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {!result ? <p className="mt-8 text-sm text-faint">Save a lead to see each check resolve.</p> : null}
    </div>
  );
}
