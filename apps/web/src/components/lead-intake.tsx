"use client";

import { DEMO_PROJECT, leadInputSchema } from "@chhaano/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { ApiError, apiFetch, type LeadSaved } from "@/lib/api";
import { SieveTrace } from "./sieve-trace";

type FormIn = z.input<typeof leadInputSchema>;
type FormOut = z.output<typeof leadInputSchema>;

const SOURCES = [
  ["form", "Walk-in or website"],
  ["99acres", "99acres"],
  ["magicbricks", "MagicBricks"],
  ["housing", "Housing.com"],
  ["meta", "Facebook / Instagram ad"],
  ["other", "Other"],
] as const;

// Only what the project sells: a BHK it doesn't have sends the WhatsApp agent to a human (no fact in its Knowledge Base).
const BHK: readonly (readonly [string, string])[] = [
  ["", "Not sure yet"],
  ...DEMO_PROJECT.bhks.map((b) => [`${b} BHK`, `${b} BHK`] as const),
];

const EMPTY: FormIn = { firstName: "", phone: "", project: "", location: "", budget: "", bhk: "", source: "form", consent: false };

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export function LeadIntake() {
  const [result, setResult] = useState<LeadSaved | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(leadInputSchema),
    defaultValues: EMPTY,
  });

  const onSubmit = async (values: FormOut) => {
    try {
      // Same-origin proxy: it checks the login cookie and adds the server secret Express wants.
      const saved = await apiFetch<LeadSaved>(
        "/api/admin/leads",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...values,
            consentSource: values.consent ? `${values.source}:intake-form` : undefined,
          }),
        },
        "",
      );
      setResult(saved);
      // On one-column layouts the result sits below the form; bring it into view.
      if (window.matchMedia("(max-width: 1023px)").matches) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        requestAnimationFrame(() => document.getElementById("lead-trace")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }));
      }
      toast.success(
        saved.junkReason
          ? "Saved as junk"
          : saved.created
            ? "Lead saved"
            : `Merged into an existing lead (enquiry ${saved.enquiryCount})`,
      );
      // Keep the source: reps usually enter several leads from one channel.
      reset({ ...EMPTY, source: values.source });
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_phone") {
        setError("phone", { message: err.message }, { shouldFocus: true });
        return;
      }
      toast.error(err instanceof Error ? err.message : "Couldn't save the lead.");
    }
  };

  const phoneError = errors.phone?.message;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="dash-panel dash-in grid gap-8" style={delay(100)}>
        <fieldset className="intake-set">
          <legend>The buyer</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="phone" className="intake-label">
                Mobile number
              </label>
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="98123 45678"
                className="dash-input intake-input intake-phone"
                aria-invalid={phoneError ? true : undefined}
                aria-describedby={phoneError ? "phone-error" : "phone-hint"}
                {...register("phone")}
              />
              {phoneError ? (
                <p id="phone-error" className="mt-1.5 text-sm text-stop">
                  {phoneError}
                </p>
              ) : (
                <p id="phone-hint" className="mt-1.5 text-sm text-faint">
                  Indian mobile. +91 is optional.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="firstName" className="intake-label">
                Name <span className="font-normal text-faint">(optional)</span>
              </label>
              <input id="firstName" autoComplete="name" placeholder="e.g. Rohan" className="dash-input intake-input" {...register("firstName")} />
            </div>
          </div>
        </fieldset>

        <fieldset className="intake-set">
          <legend>What they want</legend>
          <div className="grid gap-5 sm:grid-cols-3">
            <div>
              <label htmlFor="project" className="intake-label">
                Project
              </label>
              {/* One project for now: the WhatsApp agent, its Knowledge Base and the approved opener only know this one. */}
              <input
                id="project"
                value={DEMO_PROJECT.name}
                readOnly
                aria-describedby="project-hint"
                className="dash-input intake-input cursor-not-allowed opacity-70"
              />
              <p id="project-hint" className="mt-1 text-[12px] text-faint">
                The agent only knows this project.
              </p>
            </div>
            <div>
              <label htmlFor="location" className="intake-label">
                City or area
              </label>
              <input id="location" placeholder="Wakad, Pune" className="dash-input intake-input" {...register("location")} />
            </div>
            <div>
              <label htmlFor="budget" className="intake-label">
                Budget
              </label>
              <input id="budget" placeholder="80 lakh – 1 crore" className="dash-input intake-input" {...register("budget")} />
            </div>
          </div>
          <div className="mt-5" role="radiogroup" aria-labelledby="bhk-label">
            <p id="bhk-label" className="intake-label">
              Looking for
            </p>
            <div className="intake-chips">
              {BHK.map(([value, label]) => (
                <label key={label} className="intake-chip">
                  <input type="radio" value={value} {...register("bhk")} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
          <p className="mt-4 text-sm text-faint">All optional. The WhatsApp agent asks for whatever is missing.</p>
        </fieldset>

        <fieldset className="intake-set">
          <legend>Where they came from</legend>
          <div className="intake-chips" role="radiogroup" aria-label="Source">
            {SOURCES.map(([value, label]) => (
              <label key={value} className="intake-chip">
                <input type="radio" value={value} {...register("source")} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="intake-consent">
          <input type="checkbox" role="switch" {...register("consent")} />
          <span className="intake-switch" aria-hidden="true" />
          <span className="leading-snug">
            They agreed to get WhatsApp messages about the project
            <span className="mt-1 block text-sm text-soft">Without this, the lead is saved and checked but never messaged.</span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
          <button type="submit" disabled={isSubmitting} className="dash-btn dash-btn-pri intake-submit">
            {isSubmitting ? "Saving…" : "Save lead"}
          </button>
          <p className="text-sm text-soft">Only the mobile number is required.</p>
        </div>
      </form>

      <aside id="lead-trace" className="dash-panel dash-in scroll-mt-6 lg:sticky lg:top-6" style={delay(200)}>
        <SieveTrace result={result} />
        {result ? (
          <div className="mt-8 flex flex-wrap gap-3 border-t border-line pt-6">
            <Link href={`/dashboard/leads/${result.leadId}`} className="dash-btn dash-btn-sm">
              Open this lead
            </Link>
            <button type="button" className="dash-btn dash-btn-sm" onClick={() => setFocus("phone")}>
              Add another
            </button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
