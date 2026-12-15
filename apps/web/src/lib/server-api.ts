import "server-only";
import { getSessionUser } from "./session";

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

/** POST (or PATCH) for routes where a non-2xx status is an expected answer (login, signup, profile). */
export async function serverPost(path: string, body: unknown, method: "POST" | "PATCH" = "POST"): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${SERVER_API_URL}${path}`, {
    method,
    headers: serverHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  return { status: res.status, body: ((await res.json().catch(() => ({}))) as Record<string, unknown>) ?? {} };
}

/**
 * Same-origin GET proxy for the dashboard's polling: login cookie checked here, server secret added,
 * and only the query keys a route allows are passed on.
 */
export async function proxyGet(request: Request, path: string, allow: readonly string[]): Promise<Response> {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const res = await fetch(`${SERVER_API_URL}${path}${passQuery(request, allow)}`, { headers: serverHeaders(), cache: "no-store" });
    return new Response(await res.text(), { status: res.status, headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" } });
  } catch {
    return Response.json({ error: "api_unreachable" }, { status: 502 });
  }
}

/** Same-origin POST proxy (login cookie checked here, server secret added). Sends the JSON body on as is. */
export async function proxyPost(request: Request, path: string): Promise<Response> {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = await request.text();
  try {
    const res = await fetch(`${SERVER_API_URL}${path}`, {
      method: "POST",
      headers: serverHeaders({ "Content-Type": "application/json" }),
      body: body || "{}",
      cache: "no-store",
    });
    return new Response(await res.text(), { status: res.status, headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" } });
  } catch {
    return Response.json({ error: "api_unreachable" }, { status: 502 });
  }
}

/** Pass the allowed query keys from the incoming request on to Express. */
function passQuery(request: Request, allow: readonly string[]): string {
  const incoming = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  for (const key of allow) {
    const v = incoming.get(key);
    if (v) params.set(key, v);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** Same-origin download proxy: streams the API's body through with its Content-Type and Content-Disposition. */
export async function proxyStream(request: Request, path: string, allow: readonly string[] = []): Promise<Response> {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const res = await fetch(`${SERVER_API_URL}${path}${passQuery(request, allow)}`, { headers: serverHeaders(), cache: "no-store" });
    const headers = new Headers({ "Content-Type": res.headers.get("content-type") ?? "application/octet-stream" });
    const disposition = res.headers.get("content-disposition");
    if (disposition) headers.set("Content-Disposition", disposition);
    return new Response(res.body, { status: res.status, headers });
  } catch {
    return Response.json({ error: "api_unreachable" }, { status: 502 });
  }
}
