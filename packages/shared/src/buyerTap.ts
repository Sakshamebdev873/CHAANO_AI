import { detectDisqualifier } from "./score";

/**
 * The buyer's quick-reply taps on our templates (Kipps logs them as "Button: <label>"), plus a few typed
 * replies that mean the same thing. Kipps does not reliably run Riya's functions, so the worker reads the
 * taps from the chats itself (buyerTapWatch) and acts on them.
 */
export type BuyerTap =
  | "call_me"
  | "no_call"
  | "coming"
  | "arrived"
  | "reschedule"
  | "feedback_good"
  | "feedback_ok"
  | "feedback_bad"
  | "optin_yes"
  | "optin_no"
  /** "STOP", "msg mat karo": no more messages. */
  | "stop"
  /** Typed after a STOP: "you may message me again". */
  | "start";

/** Button labels exactly as the approved templates have them (call_offer, visit_day, visit_missed, visit_feedback, updates_optin, visit_confirmation/visit_reminder). */
const BUTTONS: Record<string, BuyerTap> = {
  "haan, call karo": "call_me",
  "whatsapp pe hi theek": "no_call",
  "haan, aa raha hoon": "coming",
  "pahunch gaya": "arrived",
  "reschedule karna hai": "reschedule",
  reschedule: "reschedule",
  "bahut achhi": "feedback_good",
  "theek thi": "feedback_ok",
  "pasand nahi aayi": "feedback_bad",
  "haan, bhejte raho": "optin_yes",
  "nahi, abhi nahi": "optin_no",
  start: "start",
  unstop: "start",
};

const NEGATION = /\b(mat|nahi|nahin|don'?t|do not|never|band)\b/i;
const CALL_ME = /\b(call|phone)\s+(?:(?:mat|nahi|nahin)\s+)?(karo|kijiye|kariye|kar do|kar dijiye|me|karna)\b|\bmujhe\s+call\b|\bcall\s+back\b/i;
const ARRIVED = /\b(pahunch|pahuch|pohoch|pohonch)\s*(gaya|gayi|gaye|gya|gyi)\b|\breached\b|\baa\s*(gaya|gayi|gaye)\b/i;

/** "kal call karo", "6 baje call kijiye": a call later, not now. Riya notes it for the expert. */
const LATER = /\b(kal|parso|baad|later|tomorrow|subah|dopahar|shaam|sham|raat|morning|evening|\d{1,2}\s*(baje|am|pm))\b/i;
/** "invite aa gaya", "brochure pahunch gaya": a message arrived, not the buyer. */
const THING = /\b(e?mail|message|msg|invite|sms|otp|link|brochure|pdf|photos?|location|confirmation|call|reply|address)\b/i;

/** Typed text only counts when it is short: a long message mentioning "call" is a conversation, not a request. */
const TYPED_MAX = 60;

const START = /^(?:(?:dobara|phir se|wapas|please|pls) )*(?:start|unstop)(?: (?:karo|kar do|kar dijiye|kijiye|again|please|pls|phir se|dobara|messages?|msgs?|updates?))*$/;

/** "START", "Start karo phir se": messages are welcome again. Not "Start date kya hai?". */
export function isStartText(content: unknown): boolean {
  return START.test(String(content ?? "").replace(/^\s*button\s*:\s*/i, "").toLowerCase().replace(/[.!\s]+$/, "").replace(/\s+/g, " ").trim());
}

export function parseBuyerTap(content: unknown): BuyerTap | null {
  const raw = String(content ?? "").trim();
  if (!raw) return null;
  const isButton = /^button\s*:/i.test(raw);
  const text = raw.replace(/^button\s*:\s*/i, "").trim();
  const label = text.toLowerCase().replace(/[.!\s]+$/, "").replace(/\s+/g, " ");
  const exact = BUTTONS[label];
  if (exact) return exact;
  if (isStartText(raw)) return "start";
  // "please don't call me" turns down the call (below), not the chat.
  if (!CALL_ME.test(text) && detectDisqualifier(text) === "optout") return "stop";
  if (isButton || text.length > TYPED_MAX) return null;
  if (CALL_ME.test(text)) return NEGATION.test(text) ? "no_call" : LATER.test(text) ? null : "call_me";
  if (ARRIVED.test(text) && !NEGATION.test(text) && !THING.test(text)) return "arrived";
  return null;
}
