import { proxyPost } from "@/lib/server-api";

/** Rep Coach: prepare the rep's call to this buyer. */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/leads/[id]/coach">) {
  const { id } = await ctx.params;
  return proxyPost(request, `/api/leads/${encodeURIComponent(id)}/coach`);
}
