// Usage: pnpm agreement [--only hot_slot,broker] [--regen] [--votes 3]
// Rubric vs an independent LLM on 20 fixed personas (see services/agreement.ts).
// Gemini writes each chat from the persona's brief, then a fresh Gemini call reads only the chat and picks a tier.
// The chats are frozen in services/agreement.chats.json (the eval set), so a rubric change is measured on the
// same chats every run. --regen writes new chats and overwrites that file; a persona with no frozen chat gets one.
// The judge votes --votes times per chat (default 3) and the majority tier counts: gemini-2.5-flash is not fully
// deterministic even at temperature 0, so one vote flips a borderline chat between runs.
// Needs LLM_API_KEY (or GEMINI_API_KEY) in apps/api/.env. LLM_MODEL overrides the model.
// Results: apps/api/scripts/out/agreement-<time>.json and .md (git-ignored).
import "dotenv/config";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  JUDGE_SYSTEM,
  PERSONAS,
  chatWriterPrompt,
  formatChat,
  parseChat,
  parseVerdict,
  rubricFor,
  summarizeAgreement,
  type AgreementRow,
} from "../services/agreement.js";

const DEFAULT_MODEL = "gemini-2.5-flash";
const key = (process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || "").trim();
const model = (process.env.LLM_MODEL || DEFAULT_MODEL).trim();

if (!key) {
  console.error("No Gemini key: set LLM_API_KEY (or GEMINI_API_KEY) in apps/api/.env, then run pnpm agreement again.");
  process.exit(1);
}

const { values } = parseArgs({ options: { only: { type: "string" }, regen: { type: "boolean" }, votes: { type: "string", default: "3" } } });
const votes = Math.max(1, Math.min(7, Number(values.votes) || 3));
const chatsPath = resolve(dirname(fileURLToPath(import.meta.url)), "../services/agreement.chats.json");
type Frozen = Record<string, AgreementRow["chat"]>;
const frozen: Frozen = existsSync(chatsPath) ? (JSON.parse(readFileSync(chatsPath, "utf8")) as Frozen) : {};
let wroteChats = false;
const only = values.only ? new Set(values.only.split(",").map((s) => s.trim())) : null;
const personas = only ? PERSONAS.filter((p) => only.has(p.id)) : PERSONAS;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One generateContent call in JSON mode. Retries once on 429/5xx, after the delay Google asks for (or 15 s). */
async function gemini(system: string, user: string, temperature: number): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { temperature, responseMimeType: "application/json" },
  });
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body,
      signal: AbortSignal.timeout(90_000),
    });
    if (res.ok) {
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought && p.text)
        .map((p) => p.text)
        .join("");
      if (!text) throw new Error("Gemini returned an empty answer");
      return text;
    }
    const detail = (await res.text()).slice(0, 400);
    if (res.status === 404) throw new Error(`model "${model}" not found (404). Set LLM_MODEL to a current Gemini model id.`);
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      const wait = Number(detail.match(/"retryDelay":\s*"(\d+)s"/)?.[1] ?? 15);
      console.log(`  ${res.status}, retrying in ${wait}s…`);
      await sleep(wait * 1000);
      continue;
    }
    throw new Error(`Gemini ${res.status}: ${detail}`);
  }
}

console.log(`Agreement check: ${personas.length} personas, model ${model}, chats ${values.regen ? "regenerated" : "frozen where available"}, ${votes} judge votes each\n`);
const rows: AgreementRow[] = [];
for (const persona of personas) {
  const rubric = rubricFor(persona);
  const row: AgreementRow = {
    id: persona.id,
    label: persona.label,
    rubricTier: rubric.tier,
    rubricScore: rubric.score,
    rubricReasons: rubric.reasons,
    geminiTier: null,
    geminiReason: "",
    match: false,
    chat: [],
  };
  try {
    const kept = !values.regen ? frozen[persona.id] : undefined;
    if (kept?.length) row.chat = kept;
    else {
      const w = chatWriterPrompt(persona);
      row.chat = parseChat(await gemini(w.system, w.user, 0.4));
      frozen[persona.id] = row.chat;
      wroteChats = true;
    }
    const verdicts = [];
    for (let v = 0; v < votes; v++) verdicts.push(parseVerdict(await gemini(JUDGE_SYSTEM, `Chat:\n${formatChat(row.chat)}`, 0)));
    const count = new Map<string, number>();
    for (const v of verdicts) count.set(v.tier, (count.get(v.tier) ?? 0) + 1);
    // Majority; on a tie, the first vote's tier among the tied ones.
    const best = Math.max(...count.values());
    const verdict = verdicts.find((v) => count.get(v.tier) === best)!;
    row.geminiTier = verdict.tier;
    row.geminiReason = votes > 1 ? `${verdict.reason} (${best}/${votes} votes)` : verdict.reason;
    row.match = verdict.tier === rubric.tier;
  } catch (err) {
    row.error = err instanceof Error ? err.message : String(err);
    if (/not found \(404\)/.test(row.error)) {
      console.error(row.error);
      process.exit(1);
    }
  }
  rows.push(row);
  const mark = row.error ? "ERR " : row.match ? "ok  " : "DIFF";
  console.log(`${mark} ${persona.id.padEnd(16)} rubric ${row.rubricTier.padEnd(5)} (${String(row.rubricScore).padStart(3)})  gemini ${row.geminiTier ?? "-"}${row.error ? `  ${row.error}` : ""}`);
}

if (wroteChats) {
  const ordered = Object.fromEntries(PERSONAS.filter((p) => frozen[p.id]).map((p) => [p.id, frozen[p.id]]));
  writeFileSync(chatsPath, JSON.stringify(ordered, null, 2) + "\n");
  console.log(`\nFroze new chats in ${chatsPath}`);
}

const s = summarizeAgreement(rows);
console.log(`\nAgreement: ${s.matches}/${s.judged} (${s.percent}%)${s.failed.length ? `, ${s.failed.length} failed` : ""}`);
for (const d of s.disagreements) console.log(`- ${d.id}: rubric ${d.rubricTier} (${d.rubricScore}), Gemini ${d.geminiTier}: ${d.geminiReason}`);

// Save the run so it can be shown (JSON for the data, Markdown for reading).
const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../scripts/out");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const jsonPath = join(outDir, `agreement-${stamp}.json`);
const mdPath = join(outDir, `agreement-${stamp}.md`);
writeFileSync(jsonPath, JSON.stringify({ model, ranAt: new Date().toISOString(), summary: { ...s, disagreements: s.disagreements.map((d) => d.id), failed: s.failed.map((f) => f.id) }, rows }, null, 2));

const md = [
  `# Rubric vs Gemini agreement`,
  ``,
  `Model: \`${model}\` · ${new Date().toISOString()} · **${s.matches}/${s.judged} agree (${s.percent}%)**`,
  ``,
  `Gemini wrote each chat once from a persona brief (frozen in \`src/services/agreement.chats.json\`), then a fresh Gemini call read only the chat and picked a tier from a sales manager's definition (no rubric points).`,
  ``,
  `| Persona | Rubric | Gemini | Match | Gemini's reason |`,
  `|---|---|---|---|---|`,
  ...rows.map((r) => `| ${r.label} (\`${r.id}\`) | ${r.rubricTier} (${r.rubricScore}) | ${r.geminiTier ?? "error"} | ${r.error ? "–" : r.match ? "✅" : "❌"} | ${(r.error ?? r.geminiReason).replace(/\|/g, "/")} |`),
  ``,
  `## Chats`,
  ...rows.flatMap((r) => [``, `### ${r.label} (\`${r.id}\`)`, ``, "```", formatChat(r.chat), "```"]),
  ``,
].join("\n");
writeFileSync(mdPath, md);
console.log(`\nSaved ${jsonPath}\n      ${mdPath}`);
