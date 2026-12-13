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

/** POST for routes where a non-2xx status is an expected answer (login, signup). */
export async function serverPost(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${SERVER_API_URL}${path}`, {
    method: "POST",
    headers: serverHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  return { status: res.status, body: ((await res.json().catch(() => ({}))) as Record<string, unknown>) ?? {} };
}
