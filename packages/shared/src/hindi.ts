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
  // Who decides, loan, broker/rent/shop: the words the decision, financing and disqualifier parsers look for.
  ["नहीं", "nahi"],
  ["नही", "nahi"],
  ["हूँ", "hoon"],
  ["हूं", "hoon"],
  ["मैं", "main"],
  ["खुद के", "khud ke"],
  ["खुद", "khud"],
  ["अकेले", "akela"],
  ["अकेला", "akela"],
  ["साथ", "saath"],
  ["दोनों", "dono"],
  ["पत्नी", "patni"],
  ["वाइफ", "wife"],
  ["पति", "pati"],
  ["हस्बैंड", "husband"],
  ["परिवार", "family"],
  ["फैमिली", "family"],
  ["घरवाले", "ghar wale"],
  ["घर वाले", "ghar wale"],
  ["माता-पिता", "parents"],
  ["मम्मी", "mummy"],
  ["पापा", "papa"],
  ["बेटे", "beta"],
  ["बेटा", "beta"],
  ["बेटी", "beti"],
  ["भाई", "bhai"],
  ["दोस्त", "dost"],
  ["के लिए", "ke liye"],
  ["डिसाइड", "decide"],
  ["फैसला", "decide"],
  ["करेंगे", "karenge"],
  ["करेगी", "karegi"],
  ["करेगा", "karega"],
  ["करूँगा", "karunga"],
  ["करूंगा", "karunga"],
  ["लोन", "loan"],
  ["प्री-अप्रूव्ड", "pre-approved"],
  ["प्री", "pre"],
  ["अप्रूव्ड", "approved"],
  ["अप्रूव", "approve"],
  ["सैंक्शन", "sanction"],
  ["मंज़ूर", "sanction"],
  ["मंजूर", "sanction"],
  ["सेविंग्स", "savings"],
  ["कैश", "cash"],
  ["चेक", "check"],
  ["बैंक", "bank"],
  ["प्रोसेस", "process"],
  ["ब्रोकर", "broker"],
  ["दलाल", "broker"],
  ["एजेंट", "agent"],
  ["डीलर", "dealer"],
  ["चैनल पार्टनर", "channel partner"],
  ["किराए", "kiraye"],
  ["किराये", "kiraye"],
  ["रेंट", "rent"],
  ["लीज़", "lease"],
  ["लीज", "lease"],
  ["पे", "pe"],
  ["पर", "par"],
  ["रहता", "reh"],
  ["रहते", "reh"],
  ["रहती", "reh"],
  ["दुकान", "dukaan"],
  ["शोरूम", "showroom"],
  ["कमर्शियल", "commercial"],
  ["चाहिए", "chahiye"],
  // BHK, visit slots and objections.
  ["बीएचके", "bhk"],
  ["सोमवार", "monday"],
  ["मंगलवार", "tuesday"],
  ["बुधवार", "wednesday"],
  ["गुरुवार", "thursday"],
  ["शुक्रवार", "friday"],
  ["शनिवार", "saturday"],
  ["रविवार", "sunday"],
  ["संडे", "sunday"],
  ["सैटरडे", "saturday"],
  ["आज", "aaj"],
  ["कल", "kal"],
  ["परसों", "parso"],
  ["सुबह", "subah"],
  ["दोपहर", "dopahar"],
  ["शाम", "shaam"],
  ["बजे", "baje"],
  ["ग्यारह", "11"],
  ["महंगा", "mehenga"],
  ["महँगा", "mehenga"],
  ["ज़्यादा", "zyada"],
  ["ज्यादा", "zyada"],
  ["दूर", "door"],
  ["छोटा", "chhota"],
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

/**
 * Devanagari numbers, units, timeline words and the decision / loan / broker / rent words → Roman Hinglish.
 * Roman text passes through (fractions still read).
 */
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
