import { proxyStream } from "@/lib/server-api";

/** Leads CSV for the current filters (no paging: the API caps it at 5,000 rows). */
export const GET = (request: Request) => proxyStream(request, "/api/leads/export", ["tier", "stage", "q", "simulated", "source"]);
