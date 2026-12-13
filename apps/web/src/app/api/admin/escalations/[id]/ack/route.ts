import { proxyPost } from "@/lib/server-api";

/** "Mark as called" from the dashboard. */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/escalations/[id]/ack">) {
  const { id } = await ctx.params;
  return proxyPost(request, `/api/escalations/${encodeURIComponent(id)}/ack`);
}
