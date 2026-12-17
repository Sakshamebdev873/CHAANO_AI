"use client";

/** Opens the browser's print dialog: "Save as PDF" there gives the developer a file. */
export function PrintButton({ label = "Print / Save PDF" }: { label?: string }) {
  return (
    <button type="button" className="dash-btn dash-btn-pri" onClick={() => window.print()}>
      {label}
    </button>
  );
}
