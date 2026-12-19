import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export type PhoneResult =
  | { ok: true; e164: string; isMobile: boolean }
  | { ok: false; reason: "empty" | "invalid" };

/**
 * Normalise an Indian (default) phone number to E.164.
 * Handles "+91 98765 43210", "098765 43210", "919876543210", "98765-43210".
 */
export function normalizePhone(raw: string | number | null | undefined): PhoneResult {
  if (raw === null || raw === undefined) return { ok: false, reason: "empty" };
  // "९८२२०११००४": typed on a Hindi keyboard, or from a Hindi sheet.
  let input = String(raw).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).trim();
  if (input === "") return { ok: false, reason: "empty" };

  // Excel often stores numbers as floats ("9876543210.0") or strips the "+".
  input = input.replace(/\.0+$/, "");
  const digits = input.replace(/\D/g, "");
  if (digits === "") return { ok: false, reason: "invalid" };
  if (!input.startsWith("+")) {
    if (digits.length === 12 && digits.startsWith("91")) input = `+${digits}`;
    else if (digits.startsWith("00")) input = `+${digits.slice(2)}`;
  }

  const parsed = parsePhoneNumberFromString(input, "IN");
  if (!parsed || !parsed.isValid()) return { ok: false, reason: "invalid" };

  const type = parsed.getType();
  const isMobile = type === "MOBILE" || type === "FIXED_LINE_OR_MOBILE";
  return { ok: true, e164: parsed.number, isMobile };
}
