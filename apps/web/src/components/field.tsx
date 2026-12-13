import type { ReactNode } from "react";

export const inputClass =
  "mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-[15px] text-ink placeholder:text-faint transition-colors hover:border-ink/30 focus:border-ink focus:outline-none aria-[invalid=true]:border-stop";

export function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {hint ? <span className="font-normal text-faint"> {hint}</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-stop">
          {error}
        </p>
      ) : null}
    </div>
  );
}
