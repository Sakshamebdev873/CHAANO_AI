import { proxyGet } from "@/lib/server-api";

export const GET = (request: Request) => proxyGet(request, "/api/stats/funnel", ["scope"]);
