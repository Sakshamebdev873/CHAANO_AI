import { normalizePhone } from "./phone.js";

export type JunkReason =
  | "invalid_phone"
  | "not_mobile"
  | "fake_number"
  | "test_entry";

export type JunkCheck =
  | { isJunk: false; e164: string }
  | { isJunk: true; reason: JunkReason; e164?: string };

const TEST_WORDS = /^(test|testing|asdf+|qwerty|abc|xyz|na|n\/a|none|null|dummy|sample|aaa+|xxx+)$/i;

/** Ten-digit national number is all one digit, or a straight run like 1234567890. */
function isFakeNational(national: string): boolean {
  if (/^(\d)\1+$/.test(national)) return true;
  const runs = ["0123456789", "1234567890", "9876543210"];
  return runs.includes(national);
}

/**
 * Cheap, deterministic junk filter that runs before any Kipps credit is spent.
 * Anything subtle (brokers, renters, wrong city) is left to the WhatsApp agent.
 */
export function junkPrecheck(input: { phone: string | number; firstName?: string }): JunkCheck {
  const phone = normalizePhone(input.phone);
  if (!phone.ok) return { isJunk: true, reason: "invalid_phone" };

  const national = phone.e164.replace(/^\+91/, "");
  if (phone.e164.startsWith("+91") && isFakeNational(national)) {
    return { isJunk: true, reason: "fake_number", e164: phone.e164 };
  }
  if (!phone.isMobile) return { isJunk: true, reason: "not_mobile", e164: phone.e164 };

  const name = input.firstName?.trim();
  if (name && TEST_WORDS.test(name)) return { isJunk: true, reason: "test_entry", e164: phone.e164 };

  return { isJunk: false, e164: phone.e164 };
}
