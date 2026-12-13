import { proxyGet } from "@/lib/server-api";

/** One lead with its score, escalations and timeline, for the call queue's side panel. */
export async function GET(request: Request, ctx: RouteContext<"/api/admin/leads/[id]">) {
  const { id } = await ctx.params;
  return proxyGet(request, `/api/leads/${encodeURIComponent(id)}`, []);
}
