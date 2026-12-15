import { proxyGet, proxyPost } from "@/lib/server-api";

export const GET = (request: Request) => proxyGet(request, "/api/leads", ["tier", "stage", "q", "simulated", "source", "limit", "cursor"]);

/** The intake form's "save lead": login checked here, then on to Express with the server secret. */
export const POST = (request: Request) => proxyPost(request, "/api/leads");
