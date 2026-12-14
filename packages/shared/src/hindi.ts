/**
 * The voice agent's speech-to-text writes Hindi answers in Devanagari ("डेढ़ करोड़", "दो महीने में"),
 * and the LLM sometimes passes them to save_qualification as is. The parsers read Roman Hinglish,
 * so this turns the Devanagari words they care about (numbers, units, a few phrases) into Roman.
 * Anything it does not know is left alone.
 */

const DIGITS = "०१२३४५६७८९";

// Longest first, so "साढ़े" wins over shorter words and "करोड़" over "करोड".
const WORDS = (
  [
  ["साढ़े", "sadhe"],
  ["सवा", "sava"],
  ["पौने", "paune"],
  ["डेढ़", "1.5"],
  ["डेढ", "1.5"],
  ["ढाई", "2.5"],
  ["करोड़", "crore"],
  ["करोड", "crore"],
  ["लाख", "lakh"],
  ["हज़ार", "k"],
  ["हजार", "k"],
  ["महीनों", "mahine"],
  ["महीने", "mahine"],
  ["महीना", "mahine"],
  ["हफ़्ते", "hafte"],
  ["हफ्ते", "hafte"],
  ["हफ़्ता", "hafte"],
  ["हफ्ता", "hafte"],
  ["साल", "saal"],
  ["तुरंत", "turant"],
  ["अभी नहीं", "abhi nahi"],
  ["देख रहा", "dekh raha"],
  ["देख रही", "dekh raha"],
  ["देख रहे", "dekh raha"],
  ["अभी", "abhi"],
  ["बस", "bas"],
  ["सिर्फ़", "sirf"],
  ["सिर्फ", "sirf"],
  ["अगले", "agle"],
  ["इस", "is"],
  ["कुछ", "kuch"],
  ["से", "se"],
  ["एक", "1"],
  ["दो", "2"],
  ["तीन", "3"],
  ["चार", "4"],
  ["पाँच", "5"],
  ["पांच", "5"],
  ["छह", "6"],
  ["छः", "6"],
  ["छे", "6"],
  ["सात", "7"],
  ["आठ", "8"],
  ["नौ", "9"],
  ["दस", "10"],
  ["बारह", "12"],
  ["पंद्रह", "15"],
  ["बीस", "20"],
  ["पच्चीस", "25"],
  ["तीस", "30"],
  ["चालीस", "40"],
  ["पचास", "50"],
  ["साठ", "60"],
  ["सत्तर", "70"],
  ["अस्सी", "80"],
  ["नब्बे", "90"],
  ["सौ", "100"],
  ] satisfies [string, string][]
).sort((a, b) => b[0].length - a[0].length);

// Hindi words have no \b in JS regex (Devanagari is not \w), so a word ends at a space, punctuation or the end.
const END = "(?=$|[\\s,.!?।;:–-])";
const WORD_RE = WORDS.map(([hi, ro]) => [new RegExp(`(^|[\\s,.!?।;:–-])${hi}${END}`, "g"), ro] as const);

/** "1.5 crore", "sadhe 3 crore" etc. after the word pass: turn the fraction words into numbers. */
function fractions(text: string): string {
  return text
    .replace(/\b(sadhe|saadhe)\s+(\d+)/g, (_, __, n) => String(Number(n) + 0.5))
    .replace(/\bsava\s+(\d+)/g, (_, n) => String(Number(n) + 0.25))
    .replace(/\bpaune\s+(\d+)/g, (_, n) => String(Number(n) - 0.25))
    .replace(/\b(dedh|derh)\b/g, "1.5")
    .replace(/\b(dhai|dhaai)\b/g, "2.5");
}

/** Devanagari numbers, units and timeline words → Roman Hinglish. Roman text passes through (fractions still read). */
export function romanizeHindi(raw: string): string {
  let text = raw.replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d)));
  if (/[ऀ-ॿ]/.test(text)) {
    // Two passes: adjacent words share the separator, so one pass can skip every other word.
    for (let pass = 0; pass < 2; pass++) {
      for (const [re, ro] of WORD_RE) text = text.replace(re, (_, pre) => `${pre}${ro}`);
    }
  }
  return fractions(text.toLowerCase());
}
