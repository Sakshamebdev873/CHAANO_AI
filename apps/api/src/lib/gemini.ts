import { env } from "../env.js";

const key = () => env.LLM_API_KEY ?? env.GEMINI_API_KEY;

export const llmConfigured = () => Boolean(key());

/** One Gemini call in JSON mode. No retry: a rep is waiting on the page, and the caller has a fallback. */
export async function geminiJson(system: string, user: string, timeoutMs = 25_000, temperature = 0.3): Promise<string> {
  const apiKey = key();
  if (!apiKey) throw new Error("No Gemini key (LLM_API_KEY or GEMINI_API_KEY)");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.LLM_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join("");
  if (!text) throw new Error("Gemini returned an empty answer");
  return text;
}
