import { getSessionUser } from "@/lib/session";
import { SERVER_API_URL, serverHeaders } from "@/lib/server-api";

/**
 * Download a past upload. The API answers with a short-lived signed Cloudinary link (the file is private),
 * so after the login check this redirects the browser there.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/admin/files/[id]/download">) {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await fetch(`${SERVER_API_URL}/api/files/${encodeURIComponent(id)}/download`, { headers: serverHeaders(), cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; message?: string };
    if (!res.ok || !body.url) return Response.json({ error: body.error ?? "download_failed", message: body.message }, { status: res.ok ? 502 : res.status });
    return Response.redirect(body.url, 302);
  } catch {
    return Response.json({ error: "api_unreachable" }, { status: 502 });
  }
}
