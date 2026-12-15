type Cell = string | number | null | undefined;

/** A text cell starting with one of these is read as a formula by Excel / Sheets (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(v);
  let s = FORMULA_START.test(v) ? `'${v}` : v;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** RFC 4180 CSV with CRLF line ends and a UTF-8 BOM so Excel reads ₹ and Hindi names. */
export function toCsv(header: string[], rows: Cell[][]): string {
  return `﻿${[header, ...rows].map((r) => `${r.map(cell).join(",")}\r\n`).join("")}`;
}
