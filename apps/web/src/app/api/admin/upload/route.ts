import { SERVER_API_URL, serverHeaders } from "@/lib/server-api";
import { getSessionUser } from "@/lib/session";

/** Browser → here (login cookie) → Express (server secret). The browser never sees the secret. */
export async function POST(request: Request) {
  if (!(await getSessionUser())) return Response.json({ error: "unauthorized" }, { status: 401 });

  let res: Response;
  try {
    res = await fetch(`${SERVER_API_URL}/api/leads/upload`, {
      method: "POST",
      headers: serverHeaders(),
      body: await request.formData(),
    });
  } catch {
    return Response.json({ error: "api_unreachable", message: "The Chhaano API isn't answering." }, { status: 502 });
  }
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" },
  });
}
