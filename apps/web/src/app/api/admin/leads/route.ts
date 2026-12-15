import { proxyGet } from "@/lib/server-api";

export const GET = (request: Request) => proxyGet(request, "/api/leads", ["tier", "stage", "q", "simulated", "source", "limit", "cursor"]);
