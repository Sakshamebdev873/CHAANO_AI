import "server-only";

/** Express base URL as seen from the Next.js server (may differ from the public one). */
export const SERVER_API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

/** Headers that prove to Express this call comes from the Next.js server, not a browser. */
export function serverHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const secret = process.env.SERVER_SECRET;
  return { ...(secret ? { "X-Server-Secret": secret } : {}), ...extra };
}

export async function serverApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SERVER_API_URL}${path}`, {
    ...init,
    headers: { ...serverHeaders(), ...(init.headers as Record<string, string> | undefined) },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`API ${res.status} on ${path}`);
  return (await res.json()) as T;
}
