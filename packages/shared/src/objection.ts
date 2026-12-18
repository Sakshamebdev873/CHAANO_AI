import { romanizeHindi } from "./hindi";

/**
 * What the buyer did not like after a visit, as one category the dashboard and the market report can count.
 * Order matters: "loan nahi milega, mehenga hai" is about money first, so loan before price.
 */
export type ObjectionCategory = "price" | "size" | "location" | "loan" | "possession" | "other";

const RULES: Array<[ObjectionCategory, RegExp]> = [
  ["loan", /\b(loan|emi|bank|down ?payment|finance|cibil)\b/i],
  ["price", /\b(price|mehe?nga|mahe?nga|costly|expensive|rate|budget|paisa|paise|zyada|jyada|kam karo|discount)\b/i],
  ["size", /\b(chhota|chota|small|size|carpet|sq ?ft|area|space|tight|kamra|room|balcony)\b/i],
  ["possession", /\b(possession|late|delay|ready|construction|kab milega|2027|2028|2029)\b/i],
  ["location", /\b(door|dur|far|location|road|traffic|office|school|connectivity|metro|area acha nahi|locality)\b/i],
];

export function parseObjection(text: string | null | undefined): ObjectionCategory | undefined {
  const t = romanizeHindi(text ?? "").trim();
  if (!t) return undefined;
  for (const [cat, re] of RULES) if (re.test(t)) return cat;
  return "other";
}

/** As saved on the lead: "price: bahut mehenga hai" (category, then the buyer's words, one line, 120 chars). */
export function objectionText(text: string): string | undefined {
  const cat = parseObjection(text);
  if (!cat) return undefined;
  const words = text.replace(/\s+/g, " ").trim();
  return `${cat}: ${words.length > 120 ? `${words.slice(0, 119)}…` : words}`;
}
