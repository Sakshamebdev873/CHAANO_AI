"use client";

import { leadInputSchema } from "@chhaano/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { ApiError, apiFetch, type LeadSaved } from "@/lib/api";
import { Field, inputClass } from "./field";
import { SieveTrace } from "./sieve-trace";

type FormIn = z.input<typeof leadInputSchema>;
type FormOut = z.output<typeof leadInputSchema>;

const SOURCES = [
  ["form", "Walk-in or website form"],
  ["99acres", "99acres"],
  ["magicbricks", "MagicBricks"],
  ["housing", "Housing.com"],
  ["meta", "Facebook / Instagram ad"],
  ["other", "Other"],
] as const;

const BHK = ["1 BHK", "2 BHK", "3 BHK", "4+ BHK", "Plot"];

const EMPTY: FormIn = { firstName: "", phone: "", project: "", location: "", budget: "", bhk: "", source: "form", consent: false };

export function LeadIntake() {
  const [result, setResult] = useState<LeadSaved | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(leadInputSchema),
    defaultValues: EMPTY,
  });

  const onSubmit = async (values: FormOut) => {
    try {
      const saved = await apiFetch<LeadSaved>("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          consentSource: values.consent ? `${values.source}:intake-form` : undefined,
        }),
      });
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
      // Keep the source: judges and reps usually enter several leads from one channel.
      reset({ ...EMPTY, source: values.source });
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_phone") {
        setError("phone", { message: err.message });
        return;
      }
      toast.error(err instanceof Error ? err.message : "Couldn't save the lead.");
    }
  };

  const err = (name: keyof FormIn) => errors[name]?.message;
  const a11y = (name: keyof FormIn) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  return (
    <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-16">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5 sm:grid-cols-2">
        <Field id="firstName" label="Name" hint="(optional)" error={err("firstName")}>
          <input id="firstName" autoComplete="name" className={inputClass} {...a11y("firstName")} {...register("firstName")} />
        </Field>
        <Field id="phone" label="Mobile number" error={err("phone")}>
          <input
            id="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="98123 45678"
            className={`${inputClass} font-mono`}
            {...a11y("phone")}
            {...register("phone")}
          />
        </Field>
        <Field id="project" label="Project" hint="(optional)" error={err("project")}>
          <input id="project" placeholder="e.g. Skyline Residency" className={inputClass} {...register("project")} />
        </Field>
        <Field id="location" label="City or area" hint="(optional)" error={err("location")}>
          <input id="location" placeholder="e.g. Wakad, Pune" className={inputClass} {...register("location")} />
        </Field>
        <Field id="budget" label="Budget" hint="(optional)" error={err("budget")}>
          <input id="budget" placeholder="e.g. 80 lakh – 1 crore" className={inputClass} {...register("budget")} />
        </Field>
        <Field id="bhk" label="Looking for" hint="(optional)">
          <select id="bhk" className={inputClass} {...register("bhk")}>
            <option value="">Not sure yet</option>
            {BHK.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </Field>
        <Field id="source" label="Where the lead came from" className="sm:col-span-2">
          <select id="source" className={inputClass} {...register("source")}>
            {SOURCES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-chip p-4 sm:col-span-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-ink" {...register("consent")} />
          <span className="leading-snug">
            This person agreed to get WhatsApp messages about the project
            <span className="mt-1 block text-sm text-soft">Without this, the lead is saved and checked but never messaged.</span>
          </span>
        </label>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-full bg-ink px-7 py-3 font-medium text-paper transition-opacity hover:opacity-85 disabled:opacity-50"
          >
            {isSubmitting ? "Saving…" : "Save lead"}
          </button>
        </div>
      </form>

      <aside id="lead-trace" className="scroll-mt-6 lg:border-l lg:border-line lg:pl-12">
        <SieveTrace result={result} />
      </aside>
    </div>
  );
}
